//! Windows backend (SRS §42).
//!
//! Socket discovery uses `GetExtendedTcpTable` / `GetExtendedUdpTable` through
//! `netstat2` instead of parsing `netstat`/`tasklist` output.
//!
//! Windows has no SIGTERM. The closest thing to a polite request is WM_CLOSE,
//! posted to the process's visible top-level windows — what Task Manager's
//! "End task" and `taskkill` without `/F` do. Console and background
//! processes (node, python, java: most dev servers) have no window, so for
//! them there is nothing to ask, and the platform says so with
//! [`SignalOutcome::NoGracefulPath`] rather than reporting a failure.
//!
//! A forced stop is `TerminateProcess`. Both paths call Win32 directly and read
//! `GetLastError`, so the outcome never depends on parsing localised command
//! output, and no shell is involved (SR-004).

use std::os::windows::process::CommandExt;
use std::process::Command;

use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};
use windows_sys::Win32::Foundation::{
    CloseHandle, GetLastError, ERROR_ACCESS_DENIED, ERROR_INVALID_PARAMETER, HANDLE, HWND, LPARAM,
    WAIT_TIMEOUT,
};
use windows_sys::Win32::System::Threading::{
    OpenProcess, TerminateProcess, WaitForSingleObject, PROCESS_QUERY_LIMITED_INFORMATION,
    PROCESS_SYNCHRONIZE, PROCESS_TERMINATE,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetWindowThreadProcessId, IsWindowVisible, PostMessageW, WM_CLOSE,
};

use super::{enumerate_sockets, PortProvider, RawSocket, SignalOutcome, Termination};
use crate::error::Result;

/// Do not let the user shoot Windows in the foot (FR-008).
const PROTECTED: &[&str] = &[
    "System",
    "System Idle Process",
    "Registry",
    "smss.exe",
    "csrss.exe",
    "wininit.exe",
    "winlogon.exe",
    "services.exe",
    "lsass.exe",
    "svchost.exe",
    "spoolsv.exe",
    "dwm.exe",
    "fontdrvhost.exe",
    "sihost.exe",
    "ctfmon.exe",
    "explorer.exe",
    "MsMpEng.exe",
    "SearchIndexer.exe",
    "Memory Compression",
];

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Default, Clone, Copy)]
pub struct WindowsPortProvider;

impl PortProvider for WindowsPortProvider {
    fn get_ports(&self, include_udp: bool) -> Result<Vec<RawSocket>> {
        enumerate_sockets(include_udp)
    }

    fn terminate(&self, pid: u32, mode: Termination) -> SignalOutcome {
        match mode {
            Termination::Graceful => close_windows(pid),
            Termination::Forced => terminate_process(pid),
        }
    }

    fn is_alive(&self, pid: u32) -> bool {
        match open(pid, PROCESS_SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION) {
            // Signalled means exited, even while someone still holds a handle
            // to it and it lingers in the process table.
            Ok(handle) => {
                // SAFETY: `handle` is a live process handle owned by `handle`.
                let rc = unsafe { WaitForSingleObject(handle.0, 0) };
                rc == WAIT_TIMEOUT
            }
            Err(SignalOutcome::NoSuchProcess) => false,
            // We may not open it, so ask the process table instead.
            Err(_) => {
                let mut system = System::new();
                system.refresh_processes_specifics(
                    ProcessesToUpdate::Some(&[Pid::from_u32(pid)]),
                    true,
                    ProcessRefreshKind::nothing(),
                );
                system.process(Pid::from_u32(pid)).is_some()
            }
        }
    }

    fn is_protected(&self, name: &str, pid: u32, executable: Option<&str>) -> bool {
        if pid <= 4 {
            return true;
        }
        if PROTECTED.iter().any(|p| p.eq_ignore_ascii_case(name)) {
            return true;
        }
        executable.is_some_and(|exe| {
            let lower = exe.to_ascii_lowercase().replace('/', "\\");
            lower.contains("\\windows\\system32\\") || lower.contains("\\windows\\syswow64\\")
        })
    }

    fn is_elevated(&self) -> bool {
        // A non-elevated process cannot open the SCM database for write.
        Command::new("net")
            .args(["session"])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
    }
}

/// A process handle that closes itself.
struct OwnedHandle(HANDLE);

impl Drop for OwnedHandle {
    fn drop(&mut self) {
        // SAFETY: the handle came from a successful `OpenProcess` and is
        // closed exactly once, here.
        unsafe { CloseHandle(self.0) };
    }
}

/// Map the thread's last Win32 error onto the outcomes the UI distinguishes.
fn last_error() -> SignalOutcome {
    // SAFETY: `GetLastError` only reads thread-local state.
    match unsafe { GetLastError() } {
        ERROR_ACCESS_DENIED => SignalOutcome::PermissionDenied,
        // `OpenProcess` reports an unknown pid as an invalid parameter.
        ERROR_INVALID_PARAMETER => SignalOutcome::NoSuchProcess,
        _ => SignalOutcome::Failed,
    }
}

fn open(pid: u32, access: u32) -> std::result::Result<OwnedHandle, SignalOutcome> {
    // SAFETY: plain FFI call; a null return is handled below.
    let handle = unsafe { OpenProcess(access, 0, pid) };
    if handle.is_null() {
        Err(last_error())
    } else {
        Ok(OwnedHandle(handle))
    }
}

fn terminate_process(pid: u32) -> SignalOutcome {
    let handle = match open(pid, PROCESS_TERMINATE) {
        Ok(handle) => handle,
        Err(outcome) => return outcome,
    };
    // SAFETY: `handle` was opened with PROCESS_TERMINATE and is still open.
    if unsafe { TerminateProcess(handle.0, 1) } != 0 {
        SignalOutcome::Delivered
    } else {
        last_error()
    }
}

/// Post WM_CLOSE to every visible top-level window `pid` owns.
///
/// Hidden helper windows (IME, tray, message pumps) are skipped: closing one
/// of those can leave an app half torn down instead of shut down.
fn close_windows(pid: u32) -> SignalOutcome {
    // Confirm the process exists and is ours to signal before looking for
    // windows, so "no window" never hides "no process" or "access denied".
    if let Err(outcome) = open(pid, PROCESS_TERMINATE) {
        return outcome;
    }

    struct Search {
        pid: u32,
        posted: usize,
    }

    unsafe extern "system" fn visit(hwnd: HWND, lparam: LPARAM) -> i32 {
        // SAFETY: `lparam` is the `&mut Search` passed to `EnumWindows` below,
        // which outlives the enumeration.
        let search = unsafe { &mut *(lparam as *mut Search) };
        let mut owner = 0u32;
        // SAFETY: `hwnd` comes from the enumeration; `owner` is a valid out-pointer.
        unsafe { GetWindowThreadProcessId(hwnd, &mut owner) };
        // SAFETY: as above.
        if owner == search.pid
            && unsafe { IsWindowVisible(hwnd) } != 0
            && unsafe { PostMessageW(hwnd, WM_CLOSE, 0, 0) } != 0
        {
            search.posted += 1;
        }
        1 // keep enumerating
    }

    let mut search = Search { pid, posted: 0 };
    // SAFETY: `visit` matches WNDENUMPROC and `search` lives for the call.
    unsafe { EnumWindows(Some(visit), &mut search as *mut Search as LPARAM) };

    if search.posted > 0 {
        SignalOutcome::Delivered
    } else {
        SignalOutcome::NoGracefulPath
    }
}
