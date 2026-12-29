//! Lets PhoneBox and DashHub end together with HubMods, also if someone ends it in the Task Manager.
//!
//! Windows does that: they are put into a job that only HubMods holds, and Windows ends what is in
//! it when the last one who holds it is gone.

use std::collections::HashSet;
use std::io;
use std::os::windows::ffi::OsStringExt;
use std::path::{Path, PathBuf};

use log::{info, warn};
use windows::Win32::Foundation::{CloseHandle, HANDLE};
use windows::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK, JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectExtendedLimitInformation,
    SetInformationJobObject,
};
use windows::Win32::System::Threading::{
    OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SET_QUOTA, PROCESS_TERMINATE,
    QueryFullProcessImageNameW,
};
use windows::core::PWSTR;

use crate::usage::processes;

pub struct Together {
    job: HANDLE,
    /// Of the programs that belong here.
    folders: Vec<PathBuf>,
    /// The processes of the last look, which need not be looked at again.
    known: HashSet<u32>,
}

// The job belongs to no thread.
unsafe impl Send for Together {}

impl Together {
    pub fn new(folders: Vec<PathBuf>) -> io::Result<Self> {
        // What they open themselves, like a browser or a game, is the user's: it is not in the job.
        let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        limits.BasicLimitInformation.LimitFlags =
            JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK;
        let size = size_of_val(&limits) as u32;
        let job = unsafe { CreateJobObjectW(None, None)? };
        let this = Self { job, folders, known: HashSet::new() };
        unsafe { SetInformationJobObject(job, JobObjectExtendedLimitInformation, (&raw const limits).cast(), size)? };
        Ok(this)
    }

    /// Takes in what has started since the last look, no matter who started it.
    pub fn look(&mut self) {
        let all: HashSet<u32> = processes().iter().map(|each| each.number).collect();
        for number in all.difference(&self.known) {
            let Some(program) = program(*number).filter(|program| self.belongs(program)) else { continue };
            let name = program.file_name().unwrap_or_default().display();
            match self.take(*number) {
                Ok(()) => info!("{name} ends together with HubMods"),
                Err(problem) => warn!("{name} will not end together with HubMods: {problem}"),
            }
        }
        self.known = all;
    }

    fn belongs(&self, program: &Path) -> bool {
        // Their uninstallers must be able to finish.
        let name = program.file_name().unwrap_or_default().to_string_lossy().to_lowercase();
        let program = lower(program);
        !name.starts_with("unins") && self.folders.iter().any(|folder| program.starts_with(lower(folder)))
    }

    fn take(&self, number: u32) -> windows::core::Result<()> {
        unsafe {
            let process = OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, false, number)?;
            let taken = AssignProcessToJobObject(self.job, process);
            let _ = CloseHandle(process);
            taken
        }
    }
}

impl Drop for Together {
    fn drop(&mut self) {
        let _ = unsafe { CloseHandle(self.job) };
    }
}

fn lower(path: &Path) -> PathBuf {
    path.to_string_lossy().to_lowercase().into()
}

/// The file of a process, if Windows tells.
fn program(number: u32) -> Option<PathBuf> {
    let mut name = [0; 1024];
    let mut length = name.len() as u32;
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, number).ok()?;
        let told = QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, PWSTR(name.as_mut_ptr()), &raw mut length);
        let _ = CloseHandle(process);
        told.ok()?;
    }
    Some(std::ffi::OsString::from_wide(&name[..length as usize]).into())
}
