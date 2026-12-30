pub mod cookies;

use anyhow::Context;
use base64::prelude::*;
use keyring_core::Entry;
use keyring_core::Error::{Ambiguous, NoEntry};
use std::sync::LazyLock;

static DEFAULT_STORE: LazyLock<keyring_core::Result<()>> = LazyLock::new(set_default_store);

pub enum SecretKey {
    CookieStoreEncryptionKey,
}

impl SecretKey {
    pub const fn as_str(&self) -> &'static str {
        match self {
            SecretKey::CookieStoreEncryptionKey => "cookie-store-encryption-key",
        }
    }
}

#[allow(dead_code)]
pub fn get(key: SecretKey) -> anyhow::Result<Option<String>> {
    read(&entry_for_key(key)?, unlock_default_keyring)
}

pub fn get_binary(key: SecretKey) -> anyhow::Result<Option<Vec<u8>>> {
    read(&entry_for_key(key)?, unlock_default_keyring)?
        .map(|password| {
            BASE64_STANDARD
                .decode(password)
                .context("Failed to decode password")
        })
        .transpose()
}

#[allow(dead_code)]
pub fn set(key: SecretKey, value: &str) -> anyhow::Result<()> {
    write(&entry_for_key(key)?, value)
}

pub fn set_binary(key: SecretKey, value: &[u8]) -> anyhow::Result<()> {
    write(&entry_for_key(key)?, &BASE64_STANDARD.encode(value))
}

pub fn remove(key: SecretKey) -> anyhow::Result<()> {
    delete(&entry_for_key(key)?)
}

fn read(
    entry: &Entry,
    unlock: impl FnOnce() -> anyhow::Result<bool>,
) -> anyhow::Result<Option<String>> {
    let password = match entry.get_password() {
        Err(NoEntry) if unlock()? => entry.get_password(),
        password => password,
    };
    match password {
        Ok(password) => Ok(Some(password)),
        Err(NoEntry) => Ok(None),
        Err(err @ Ambiguous(_)) => {
            log::warn!("Ignoring duplicate keyring entries until the next write: {err}");
            Ok(None)
        }
        Err(err) => Err(anyhow::anyhow!(err).context("Failed to get password")),
    }
}

fn write(entry: &Entry, value: &str) -> anyhow::Result<()> {
    match entry.set_password(value) {
        Err(Ambiguous(_)) => {
            delete(entry)?;
            entry.set_password(value)
        }
        result => result,
    }
    .context("Failed to set password")
}

fn delete(entry: &Entry) -> anyhow::Result<()> {
    match entry.delete_credential() {
        Err(Ambiguous(duplicates)) => duplicates.iter().try_for_each(Entry::delete_credential),
        Err(NoEntry) => Ok(()),
        result => result,
    }
    .context("Failed to delete credential")
}

/// Returns whether the default keyring was locked and is unlocked now, which may have prompted the
/// user. A locked oo7 keyring (Fedora 45) cannot search its entries and reports them as missing.
/// Gives up on an unanswered prompt, as oo7 can fail to complete one and startup waits for this.
#[cfg(target_os = "linux")]
fn unlock_default_keyring() -> anyhow::Result<bool> {
    use dbus_secret_service::{EncryptionType, Error, SecretService};

    const PROMPT_TIMEOUT_SECS: u64 = 60;

    let service =
        SecretService::connect_with_max_prompt_timeout(EncryptionType::Plain, PROMPT_TIMEOUT_SECS)
            .context("Failed to connect to the secret service")?;
    let keyring = match service.get_default_collection() {
        Err(Error::NoResult) => return Ok(false),
        keyring => keyring.context("Failed to get the default keyring")?,
    };
    if !keyring
        .is_locked()
        .context("Failed to check the default keyring")?
    {
        return Ok(false);
    }

    log::info!("Default keyring is locked, asking to unlock it");
    keyring
        .unlock()
        .context("Failed to unlock the default keyring")?;
    Ok(true)
}

#[cfg(not(target_os = "linux"))]
fn unlock_default_keyring() -> anyhow::Result<bool> {
    Ok(false)
}

fn set_default_store() -> keyring_core::Result<()> {
    #[cfg(target_os = "linux")]
    let store = dbus_secret_service_keyring_store::Store::new()?;
    #[cfg(target_os = "macos")]
    let store = apple_native_keyring_store::keychain::Store::new()?;
    #[cfg(target_os = "windows")]
    let store = windows_native_keyring_store::Store::new()?;
    keyring_core::set_default_store(store);
    Ok(())
}

fn entry_for_key(key: SecretKey) -> anyhow::Result<Entry> {
    if let Err(err) = &*DEFAULT_STORE {
        anyhow::bail!("Failed to initialize credential store: {err}");
    }
    Entry::new(env!("CARGO_PKG_NAME"), key.as_str()).context("Failed to create entry")
}

#[cfg(test)]
mod tests {
    use super::*;
    use keyring_core::api::CredentialStoreApi;
    use std::collections::HashMap;

    #[cfg(target_os = "linux")]
    #[tokio::test(flavor = "multi_thread")]
    async fn store_access_inside_tokio_runtime_does_not_panic() {
        let _ = get(SecretKey::CookieStoreEncryptionKey);
    }

    fn missing_entry() -> Entry {
        let store = keyring_core::sample::Store::new().unwrap();
        store.build("service", "user", None).unwrap()
    }

    #[test]
    fn missing_entry_is_read_again_after_unlocking() {
        let entry = missing_entry();

        let password = read(&entry, || {
            entry.set_password("stored")?;
            Ok(true)
        });

        assert_eq!(password.unwrap().as_deref(), Some("stored"));
    }

    #[test]
    fn failed_unlock_does_not_read_as_missing() {
        assert!(read(&missing_entry(), || anyhow::bail!("dismissed")).is_err());
    }

    fn duplicate_entries() -> Entry {
        let store = keyring_core::sample::Store::new().unwrap();
        for comment in ["first", "second"] {
            let modifiers = HashMap::from([("force-create", comment)]);
            store.build("service", "user", Some(&modifiers)).unwrap();
        }
        let entry = store.build("service", "user", None).unwrap();
        assert!(matches!(entry.get_password(), Err(Ambiguous(_))));
        entry
    }

    #[test]
    fn duplicate_entries_read_as_missing() {
        assert_eq!(read(&duplicate_entries(), || Ok(false)).unwrap(), None);
    }

    #[test]
    fn writing_replaces_duplicate_entries() {
        let entry = duplicate_entries();

        write(&entry, "new").unwrap();

        assert_eq!(read(&entry, || Ok(false)).unwrap().as_deref(), Some("new"));
    }

    #[test]
    fn deleting_removes_all_duplicate_entries() {
        let entry = duplicate_entries();

        delete(&entry).unwrap();

        assert!(matches!(entry.get_password(), Err(NoEntry)));
    }
}
