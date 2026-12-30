use crate::config::{APP_USER_AGENT, AppConfig, BackendEndpoint};
use crate::error::{Error, StartupError, StartupErrorExt};
use crate::secrets::cookies::SecureCookieStore;
use anyhow::Context;
use reqwest::StatusCode;
use serde::Serialize;
use serde::de::DeserializeOwned;
use std::error::Error as StdError;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};
use url::Url;

pub struct HttpState {
    config: AppConfig,
    http_client: reqwest::Client,
    cookie_store: Arc<SecureCookieStore>,
}

impl HttpState {
    pub fn new(app: &AppHandle) -> Result<Self, StartupError> {
        let config_dir = app
            .path()
            .app_config_dir()
            .map_startup_err(StartupError::Config)?;
        let data_dir = app
            .path()
            .app_local_data_dir()
            .map_startup_err(StartupError::Config)?;

        let cookie_store = Arc::new(
            SecureCookieStore::new(data_dir.join(".cookies"))
                .context("Failed to create secure cookie store")
                .map_startup_err(StartupError::Config)?,
        );
        let config = AppConfig::parse(&config_dir).map_startup_err(StartupError::Config)?;

        Ok(Self {
            config: config.clone(),
            http_client: reqwest::ClientBuilder::new()
                .user_agent(APP_USER_AGENT)
                .cookie_provider(cookie_store.clone())
                .connect_timeout(Duration::from_millis(config.backend.connect_timeout_ms))
                .timeout(Duration::from_millis(config.backend.timeout_ms))
                .build()
                .context("Failed to build HTTP client")
                .map_startup_err(StartupError::Other)?,
            cookie_store,
        })
    }

    /// Saves the session cookies to disk, logging a failure instead of returning it.
    pub async fn persist_or_log(&self) {
        let cookie_store = self.cookie_store.clone();
        // The keyring lookup can sit behind an unlock prompt for as long as the user takes.
        match tauri::async_runtime::spawn_blocking(move || cookie_store.save()).await {
            Ok(Ok(())) => {}
            Ok(Err(err)) => log::error!("Failed to save cookie store: {err:#}"),
            Err(err) => log::error!("Failed to run cookie store save: {err}"),
        }
    }

    pub fn clear_cookie_store(&self) -> anyhow::Result<()> {
        self.cookie_store
            .clear()
            .context("Failed to clear cookie store")
    }

    pub async fn http_get<R>(
        &self,
        endpoint: BackendEndpoint,
        query: Option<&[(&str, &str)]>,
    ) -> Result<R, Error>
    where
        R: DeserializeOwned + Default,
    {
        let request_url = self.parse_http_request_url(&endpoint, query)?;

        log::trace!("Performing HTTP GET request: {}", request_url.as_str());
        let started = Instant::now();
        let mut request = self.http_client.get(request_url.clone());
        if let Some(timeout) = endpoint.timeout()
            && timeout.as_millis() > self.config.backend.timeout_ms.into()
        {
            request = request.timeout(timeout);
        }
        let response = request
            .send()
            .await
            .map_err(|err| map_reqwest_error(err, "GET", &request_url, started))?
            .error_for_status()
            .map_err(|err| map_reqwest_status_code(err, "GET", &request_url))?;

        let result = if response.status() == StatusCode::NO_CONTENT {
            R::default()
        } else {
            response
                .json::<R>()
                .await
                .context("Failed to parse HTTP GET response")?
        };

        log::trace!("HTTP GET request succeeded: {}", request_url.as_str());
        Ok(result)
    }

    pub async fn http_post<R, P>(
        &self,
        endpoint: BackendEndpoint,
        query: Option<&[(&str, &str)]>,
        payload: Option<P>,
    ) -> Result<R, Error>
    where
        R: DeserializeOwned + Default,
        P: Serialize,
    {
        let request_url = self.parse_http_request_url(&endpoint, query)?;

        log::trace!("Performing HTTP POST request: {}", request_url.as_str());
        let started = Instant::now();
        let mut request = self.http_client.post(request_url.clone());
        if let Some(payload) = payload {
            request = request.json(&payload);
        };
        if let Some(timeout) = endpoint.timeout()
            && timeout.as_millis() > self.config.backend.timeout_ms.into()
        {
            request = request.timeout(timeout);
        }
        let response = request
            .send()
            .await
            .map_err(|err| map_reqwest_error(err, "POST", &request_url, started))?
            .error_for_status()
            .map_err(|err| map_reqwest_status_code(err, "POST", &request_url))?;

        let result = if response.status() == StatusCode::NO_CONTENT {
            R::default()
        } else {
            response
                .json::<R>()
                .await
                .context("Failed to parse HTTP POST response")?
        };

        log::trace!("HTTP POST request succeeded: {}", request_url.as_str());
        Ok(result)
    }

    pub async fn http_delete<R>(
        &self,
        endpoint: BackendEndpoint,
        query: Option<&[(&str, &str)]>,
    ) -> Result<R, Error>
    where
        R: DeserializeOwned + Default,
    {
        let request_url = self.parse_http_request_url(&endpoint, query)?;

        log::trace!("Performing HTTP DELETE request: {}", request_url.as_str());
        let started = Instant::now();
        let mut request = self.http_client.delete(request_url.clone());
        if let Some(timeout) = endpoint.timeout()
            && timeout.as_millis() > self.config.backend.timeout_ms.into()
        {
            request = request.timeout(timeout);
        }
        let response = request
            .send()
            .await
            .map_err(|err| map_reqwest_error(err, "DELETE", &request_url, started))?
            .error_for_status()
            .map_err(|err| map_reqwest_status_code(err, "DELETE", &request_url))?;

        let result = if response.status() == StatusCode::NO_CONTENT {
            R::default()
        } else {
            response
                .json::<R>()
                .await
                .context("Failed to parse HTTP DELETE response")?
        };

        log::trace!("HTTP DELETE request succeeded: {}", request_url.as_str());
        Ok(result)
    }

    fn parse_http_request_url(
        &self,
        endpoint: &BackendEndpoint,
        query: Option<&[(&str, &str)]>,
    ) -> anyhow::Result<Url> {
        if let Some(query) = query {
            Url::parse_with_params(&self.config.backend.endpoint_url(endpoint), query)
                .context("Failed to parse HTTP request URL with params")
        } else {
            Url::parse(&self.config.backend.endpoint_url(endpoint))
                .context("Failed to parse HTTP request URL")
        }
    }
}

fn map_reqwest_error(err: reqwest::Error, method: &str, url: &Url, started: Instant) -> Error {
    let err = err.without_url();
    let kind = if err.is_timeout() {
        "timed out"
    } else if err.is_connect() {
        "could not connect"
    } else {
        "failed"
    };
    let message = format!(
        "{method} {} {kind} after {} ms: {}",
        url.path(),
        started.elapsed().as_millis(),
        error_chain(&err),
    );
    log::warn!("HTTP request {message}");
    Error::Network(message)
}

fn error_chain(err: &dyn StdError) -> String {
    let mut chain = err.to_string();
    let mut source = err.source();
    while let Some(cause) = source {
        chain.push_str(": ");
        chain.push_str(&cause.to_string());
        source = cause.source();
    }
    chain
}

fn map_reqwest_status_code(err: reqwest::Error, method: &str, url: &Url) -> Error {
    let err = err.without_url();
    match err.status() {
        Some(StatusCode::UNAUTHORIZED) => {
            log::debug!("HTTP {method} {} returned 401", url.path());
            Error::Unauthorized
        }
        Some(status) => {
            log::warn!("HTTP {method} {} returned {status}", url.path());
            Error::Reqwest(Box::from(err))
        }
        None => Error::Reqwest(Box::from(err)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fmt;

    #[derive(Debug)]
    struct Layer(&'static str, Option<Box<Layer>>);

    impl fmt::Display for Layer {
        fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
            f.write_str(self.0)
        }
    }

    impl StdError for Layer {
        fn source(&self) -> Option<&(dyn StdError + 'static)> {
            self.1.as_deref().map(|inner| inner as _)
        }
    }

    #[test]
    fn error_chain_joins_all_causes() {
        let err = Layer(
            "error sending request",
            Some(Box::new(Layer(
                "client error",
                Some(Box::new(Layer("timed out", None))),
            ))),
        );
        assert_eq!(
            error_chain(&err),
            "error sending request: client error: timed out"
        );
    }

    #[tokio::test]
    async fn connect_failure_message_has_context_but_no_host_or_query() {
        let url = Url::parse("http://127.0.0.1:1/some/path?secret=abc").unwrap();
        let started = Instant::now();
        let err = reqwest::Client::new()
            .get(url.clone())
            .send()
            .await
            .unwrap_err();

        let Error::Network(message) = map_reqwest_error(err, "GET", &url, started) else {
            panic!("expected Error::Network");
        };

        assert!(message.starts_with("GET /some/path could not connect after "));
        assert!(!message.contains("127.0.0.1"));
        assert!(!message.contains("secret"));
    }
}
