//! Termination commands (FR-004, FR-005, FR-006, FR-008, FR-019, FR-020).
//!
//! Every path through this module goes: validate → identify → check the
//! protected list → signal → verify → record. The verification step is what
//! lets the UI say "port 3000 is now available" honestly instead of assuming
//! the signal worked (§53).

use std::thread::sleep;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, Manager, Runtime, State};

use crate::error::{validate_pid, validate_port, Error, Result};
use crate::models::{KillOutcome, KillResult};
use crate::platform::{provider, PortProvider, SignalOutcome, Termination};
use crate::services::port_service;
use crate::services::process_service::{self, ProcessSnapshot};
use crate::services::settings_service::{new_id, now_millis, HistoryEntry, Store};

/// How long we wait for a process to actually go away before reporting back.
const GRACEFUL_WAIT: Duration = Duration::from_millis(1500);
const FORCED_WAIT: Duration = Duration::from_millis(700);
const POLL: Duration = Duration::from_millis(50);

/// FR-004 — terminate by PID, gracefully.
#[tauri::command(async)]
pub fn kill_process<R: Runtime>(
    app: AppHandle<R>,
    store: State<'_, Store>,
    pid: u32,
) -> Result<KillResult> {
    let result = terminate(&store, pid, None, false)?;
    finish(&app, std::slice::from_ref(&result));
    Ok(result)
}

/// FR-006 — terminate by PID, forcefully.
#[tauri::command(async)]
pub fn force_kill_process<R: Runtime>(
    app: AppHandle<R>,
    store: State<'_, Store>,
    pid: u32,
) -> Result<KillResult> {
    let result = terminate(&store, pid, None, true)?;
    finish(&app, std::slice::from_ref(&result));
    Ok(result)
}

/// FR-005 — free a port without the user ever seeing a PID.
///
/// A port can legitimately be held by more than one process (IPv4 + IPv6
/// listeners, pre-forked workers), so this returns one result per process.
#[tauri::command(async)]
pub fn kill_port<R: Runtime>(
    app: AppHandle<R>,
    store: State<'_, Store>,
    port: u32,
    force: Option<bool>,
) -> Result<Vec<KillResult>> {
    let port = validate_port(port)?;
    free_port(&app, &store, port, force.unwrap_or(false))
}

/// The body of [`kill_port`], reachable from the tray and the global shortcut
/// as well as from the frontend (FR-024, FR-025).
pub fn free_port<R: Runtime>(
    app: &AppHandle<R>,
    store: &Store,
    port: u16,
    force: bool,
) -> Result<Vec<KillResult>> {
    let owners = port_service::owners_of(port)?;
    if owners.is_empty() {
        // §53 — "Port 3000 is already available."
        let result = KillResult {
            success: true,
            pid: 0,
            port: Some(port),
            process_name: None,
            message: format!("Port {port} is already available."),
            outcome: KillOutcome::AlreadyFree,
            forced: force,
        };
        // The user asked for something; the log should say what happened.
        record(store, &result);
        return Ok(vec![result]);
    }

    let mut pids: Vec<u32> = owners.into_iter().map(|(pid, _)| pid).collect();
    pids.sort_unstable();
    pids.dedup();

    let results: Vec<KillResult> = pids
        .into_iter()
        .map(|pid| {
            terminate(store, pid, Some(port), force).unwrap_or_else(|e| KillResult {
                success: false,
                pid,
                port: Some(port),
                process_name: None,
                message: e.to_string(),
                outcome: match e {
                    Error::PermissionDenied(_) => KillOutcome::PermissionDenied,
                    _ => KillOutcome::Failed,
                },
                forced: force,
            })
        })
        .collect();

    finish(app, &results);
    Ok(results)
}

/// Free several ports in one pass — the tray's "Kill All Processes" (FR-024).
///
/// Deliberately not a loop over [`free_port`]: that reports each port on its
/// own, so freeing six ports would raise six notifications. Here the work is
/// batched and the user gets a single summary at the end.
///
/// Ports that turn out to be free by the time we reach them contribute nothing
/// — the list came from a scan moments earlier, and "port 5173 was already
/// available" is not news the user asked for.
pub fn free_ports<R: Runtime>(
    app: &AppHandle<R>,
    store: &Store,
    ports: &[u16],
    force: bool,
) -> Vec<KillResult> {
    let mut results: Vec<KillResult> = Vec::new();

    for &port in ports {
        let owners = match port_service::owners_of(port) {
            Ok(owners) => owners,
            Err(e) => {
                results.push(failure(0, Some(port), force, e));
                continue;
            }
        };

        let mut pids: Vec<u32> = owners.into_iter().map(|(pid, _)| pid).collect();
        pids.sort_unstable();
        pids.dedup();

        for pid in pids {
            results.push(
                terminate(store, pid, Some(port), force)
                    .unwrap_or_else(|e| failure(pid, Some(port), force, e)),
            );
        }
    }

    finish(app, &results);
    results
}

/// FR-019 — bulk termination of an explicit selection.
#[tauri::command(async)]
pub fn kill_processes<R: Runtime>(
    app: AppHandle<R>,
    store: State<'_, Store>,
    pids: Vec<u32>,
    force: Option<bool>,
) -> Result<Vec<KillResult>> {
    let force = force.unwrap_or(false);
    let mut unique = pids;
    unique.sort_unstable();
    unique.dedup();

    let results: Vec<KillResult> = unique
        .into_iter()
        .map(|pid| {
            terminate(&store, pid, None, force).unwrap_or_else(|e| failure(pid, None, force, e))
        })
        .collect();

    finish(&app, &results);
    Ok(results)
}

/// FR-020 — "kill all Node processes". Only processes that currently hold a
/// port are considered: this is a port utility, not a task manager.
#[tauri::command(async)]
pub fn kill_processes_by_name<R: Runtime>(
    app: AppHandle<R>,
    store: State<'_, Store>,
    name: String,
    force: Option<bool>,
) -> Result<Vec<KillResult>> {
    let needle = name.trim().to_ascii_lowercase();
    if needle.is_empty() {
        return Err(Error::InvalidInput(
            "No process name was given.".to_string(),
        ));
    }
    let force = force.unwrap_or(false);

    let groups = port_service::grouped(crate::services::port_service::ScanOptions {
        include_udp: true,
        include_established: false,
    })?;

    let targets: Vec<(u32, Option<u16>)> = groups
        .into_iter()
        .filter(|g| g.name.to_ascii_lowercase().contains(&needle))
        .map(|g| (g.pid, g.ports.first().map(|p| p.port)))
        .collect();

    if targets.is_empty() {
        return Err(Error::NotFound(format!(
            "No process matching \"{name}\" is holding a port."
        )));
    }

    let results: Vec<KillResult> = targets
        .into_iter()
        .map(|(pid, port)| {
            terminate(&store, pid, port, force).unwrap_or_else(|e| failure(pid, port, force, e))
        })
        .collect();

    finish(&app, &results);
    Ok(results)
}

// ---------------------------------------------------------------------------

/// The single place where a process is actually signalled.
fn terminate(store: &Store, pid: u32, port: Option<u16>, force: bool) -> Result<KillResult> {
    let pid = validate_pid(pid)?; // SR-003
    let settings = store.settings();

    if force && !settings.allow_force_kill {
        return Err(Error::InvalidInput(
            "Force kill is turned off in Settings → Safety.".to_string(),
        ));
    }

    let snapshot: Option<ProcessSnapshot> = process_service::snapshot_pid(pid);
    let Some(process) = snapshot else {
        // §53 — "The process has already stopped."
        let result = KillResult {
            success: true,
            pid,
            port,
            process_name: None,
            message: port
                .map(|p| format!("The process had already stopped. Port {p} is now available."))
                .unwrap_or_else(|| "The process had already stopped.".to_string()),
            outcome: KillOutcome::Vanished,
            forced: force,
        };
        record(store, &result);
        return Ok(result);
    };

    // FR-008 — refuse to touch the operating system's own machinery.
    if process.protected && settings.protect_system_processes {
        let result = KillResult {
            success: false,
            pid,
            port,
            process_name: Some(process.name.clone()),
            message: format!(
                "{} (PID {pid}) is a system process. Terminating it may cause system instability, \
                 so Port Baba left it alone. You can allow this in Settings → Safety.",
                process.name
            ),
            outcome: KillOutcome::Blocked,
            forced: force,
        };
        record(store, &result);
        return Ok(result);
    }

    let name = process.name.as_str();
    let freed = |what: &str| match port {
        Some(p) => format!("{name} (PID {pid}) {what}. Port {p} is now available."),
        None => format!("{name} (PID {pid}) {what}."),
    };
    let result = |success, outcome, forced, message| KillResult {
        success,
        pid,
        port,
        process_name: Some(process.name.clone()),
        message,
        outcome,
        forced,
    };

    let result = match deliver(pid, force, settings.allow_force_kill) {
        Delivery::Exited { escalated: false } => {
            let what = if force {
                "was force-stopped"
            } else {
                "terminated"
            };
            result(true, KillOutcome::Terminated, force, freed(what))
        }
        // Kill means "free the port": when asking did not work, it takes force
        // and says so, rather than leaving the user to find the second button.
        Delivery::Exited { escalated: true } => result(
            true,
            KillOutcome::Terminated,
            true,
            freed("did not respond to the shutdown request, so it was force-stopped"),
        ),
        Delivery::Denied => result(
            false,
            KillOutcome::PermissionDenied,
            force,
            permission_message(&process, port),
        ),
        Delivery::Gone => result(
            true,
            KillOutcome::Vanished,
            force,
            port.map(|p| format!("The process had already stopped. Port {p} is now available."))
                .unwrap_or_else(|| "The process had already stopped.".to_string()),
        ),
        Delivery::Failed => result(
            false,
            KillOutcome::Failed,
            force,
            format!("Unable to terminate {name} (PID {pid})."),
        ),
        Delivery::StillRunning { forced: true } => result(
            false,
            KillOutcome::Failed,
            true,
            format!(
                "{name} (PID {pid}) did not stop. It may be stuck in an uninterruptible state."
            ),
        ),
        // A window was asked to close and is still open: on Windows that is
        // usually a prompt waiting on the person, so it is theirs to answer.
        Delivery::StillRunning { forced: false } if settings.allow_force_kill => result(
            false,
            KillOutcome::Failed,
            false,
            format!(
                "{name} (PID {pid}) did not close. It may be waiting on you, for example to \
                 save changes. Switch to it, or use Force kill."
            ),
        ),
        Delivery::StillRunning { forced: false } => result(
            false,
            KillOutcome::Failed,
            false,
            format!(
                "{name} (PID {pid}) ignored the shutdown request. Stopping it takes Force kill, \
                 which is turned off in Settings → Safety."
            ),
        ),
        Delivery::NoGracefulPath => result(
            false,
            KillOutcome::Failed,
            false,
            format!(
                "{name} (PID {pid}) has no window to close, so it can only be stopped by force. \
                 Force kill is turned off in Settings → Safety."
            ),
        ),
    };

    record(store, &result);
    Ok(result)
}

/// What became of the process once we were done signalling it.
enum Delivery {
    Exited { escalated: bool },
    StillRunning { forced: bool },
    Denied,
    Gone,
    Failed,
    NoGracefulPath,
}

/// Whether a process that received the graceful request but is still running
/// after [`GRACEFUL_WAIT`] gets stopped by force.
///
/// On Unix the request is SIGTERM, and a server that ignores it is just
/// stubborn. On Windows it is WM_CLOSE to a visible window, and an app that
/// stays open is most often showing a "save changes?" prompt; force there
/// would throw away the person's work, so it is left for them to answer.
const ESCALATE_IGNORED_REQUEST: bool = !cfg!(windows);

/// Signal `pid` and wait for it to go.
///
/// A graceful request comes first. If the process has no way to receive one
/// (a windowless process on Windows), or on Unix ignores it past
/// [`GRACEFUL_WAIT`], and force is allowed, it is stopped by force instead (§11).
fn deliver(pid: u32, force: bool, may_force: bool) -> Delivery {
    let platform = provider();
    if force {
        return forced(pid, false);
    }
    match platform.terminate(pid, Termination::Graceful) {
        SignalOutcome::Delivered if wait_for_exit(pid, GRACEFUL_WAIT) => {
            Delivery::Exited { escalated: false }
        }
        SignalOutcome::Delivered if may_force && ESCALATE_IGNORED_REQUEST => {
            match forced(pid, true) {
                // It finished shutting down on its own just as we escalated.
                Delivery::Gone => Delivery::Exited { escalated: false },
                other => other,
            }
        }
        SignalOutcome::Delivered => Delivery::StillRunning { forced: false },
        SignalOutcome::NoGracefulPath if may_force => forced(pid, true),
        SignalOutcome::NoGracefulPath => Delivery::NoGracefulPath,
        SignalOutcome::PermissionDenied => Delivery::Denied,
        SignalOutcome::NoSuchProcess => Delivery::Gone,
        SignalOutcome::Failed => Delivery::Failed,
    }
}

fn forced(pid: u32, escalated: bool) -> Delivery {
    match provider().terminate(pid, Termination::Forced) {
        SignalOutcome::Delivered if wait_for_exit(pid, FORCED_WAIT) => {
            Delivery::Exited { escalated }
        }
        SignalOutcome::Delivered => Delivery::StillRunning { forced: true },
        SignalOutcome::PermissionDenied => Delivery::Denied,
        SignalOutcome::NoSuchProcess => Delivery::Gone,
        SignalOutcome::NoGracefulPath | SignalOutcome::Failed => Delivery::Failed,
    }
}

/// §49 — never escalate silently; explain what the user needs to do.
fn permission_message(process: &ProcessSnapshot, port: Option<u16>) -> String {
    let owner = process
        .user
        .as_deref()
        .map(|u| format!(" It is owned by {u}."))
        .unwrap_or_default();
    let elevation = if cfg!(target_os = "windows") {
        "Administrator privileges are required to terminate this process."
    } else {
        "Root privileges are required to terminate this process."
    };
    match port {
        Some(p) => format!(
            "Permission denied. Port {p} is owned by {} (PID {}).{owner} {elevation}",
            process.name, process.pid
        ),
        None => format!(
            "Permission denied for {} (PID {}).{owner} {elevation}",
            process.name, process.pid
        ),
    }
}

/// Poll until the process is gone or we run out of patience.
fn wait_for_exit(pid: u32, budget: Duration) -> bool {
    let platform = provider();
    let started = Instant::now();
    loop {
        if !platform.is_alive(pid) {
            return true;
        }
        if started.elapsed() >= budget {
            return false;
        }
        sleep(POLL);
    }
}

fn failure(pid: u32, port: Option<u16>, force: bool, error: Error) -> KillResult {
    KillResult {
        success: false,
        pid,
        port,
        process_name: None,
        message: error.to_string(),
        outcome: match error {
            Error::PermissionDenied(_) => KillOutcome::PermissionDenied,
            _ => KillOutcome::Failed,
        },
        forced: force,
    }
}

/// FR-022 — append to the local activity log.
fn record(store: &Store, result: &KillResult) {
    let entry = HistoryEntry {
        id: new_id(result.pid as u64),
        timestamp: now_millis(),
        port: result.port,
        pid: result.pid,
        process_name: result
            .process_name
            .clone()
            .unwrap_or_else(|| "Unknown".to_string()),
        action: if result.forced {
            "Force Kill".to_string()
        } else {
            "Kill".to_string()
        },
        result: match result.outcome {
            KillOutcome::Terminated => "Success",
            KillOutcome::AlreadyFree => "Already free",
            KillOutcome::Vanished => "Already stopped",
            KillOutcome::PermissionDenied => "Permission denied",
            KillOutcome::Blocked => "Blocked",
            KillOutcome::Failed => "Failed",
        }
        .to_string(),
        message: result.message.clone(),
    };
    // History is a convenience; failing to write it must not fail the kill.
    let _ = store.record(entry);
}

/// Tell the rest of the app something changed, and raise a notification (§54).
fn finish<R: Runtime>(app: &AppHandle<R>, results: &[KillResult]) {
    let _ = app.emit("ports:changed", ());
    // The tray lists live ports, so a kill anywhere in the app makes its menu
    // stale. This is cheap — the rebuild happens on its own thread.
    crate::rebuild_tray_menu(app);

    let store = app.try_state::<Store>();
    let notify = store.map(|s| s.settings().notifications).unwrap_or(false);
    if !notify {
        return;
    }
    if let Some(summary) = notification_text(results) {
        crate::notify(app, "Port Baba", &summary);
    }
}

fn notification_text(results: &[KillResult]) -> Option<String> {
    match results {
        [] => None,
        [single] => Some(single.message.clone()),
        many => {
            let freed = many.iter().filter(|r| r.success).count();
            Some(format!("{freed} of {} processes terminated.", many.len()))
        }
    }
}
