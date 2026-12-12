use std::sync::Arc;

use parking_lot::{Mutex, RwLock};
use tauri::{AppHandle, Emitter, Manager, Runtime};

use crate::error::FrontendError;

pub struct FrontendState {
    app: AppHandle,
    ready: RwLock<bool>,
    errors: Mutex<Vec<FrontendError>>,
}

impl FrontendState {
    pub fn new(app: AppHandle) -> FrontendStateHandle {
        Arc::new(Self {
            app,
            ready: RwLock::new(false),
            errors: Mutex::new(Vec::new()),
        })
    }

    pub fn set_ready(&self) {
        *self.ready.write() = true;
    }

    pub fn emit_error(&self, err: FrontendError) {
        if *self.ready.read() {
            self.app.emit("error", err).ok();
        } else {
            self.errors.lock().push(err);
        }
    }

    pub fn take_pending_errors(&self) -> Vec<FrontendError> {
        std::mem::take(&mut self.errors.lock())
    }
}

pub type FrontendStateHandle = Arc<FrontendState>;

pub trait FrontendErrorEmitter {
    fn emit_frontend_error(&self, err: FrontendError);
}

impl<R> FrontendErrorEmitter for AppHandle<R>
where
    R: Runtime,
{
    fn emit_frontend_error(&self, err: FrontendError) {
        self.state::<FrontendStateHandle>().emit_error(err);
    }
}
