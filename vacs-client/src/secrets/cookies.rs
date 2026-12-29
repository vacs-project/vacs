use crate::secrets;
use crate::secrets::SecretKey;
use anyhow::Context;
use chacha20poly1305::aead::Generate;
use chacha20poly1305::{
    ChaCha20Poly1305, Key, Nonce,
    aead::{Aead, KeyInit},
};
use cookie_store::{CookieStore, RawCookie, RawCookieParseError};
use reqwest::header::HeaderValue;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::RwLock;
use url::Url;

const NONCE_SIZE: usize = 12;

pub struct SecureCookieStore {
    store: RwLock<CookieStore>,
    path: PathBuf,
}

impl SecureCookieStore {
    pub fn new<P: AsRef<Path>>(path: P) -> anyhow::Result<Self> {
        let store = if path.as_ref().exists() {
            Self::load(path.as_ref(), Self::read_encryption_key())
        } else if path.as_ref().with_extension("bak").exists() {
            log::warn!("Encrypted cookie store on disk is missing, restoring from backup");
            Self::load(
                path.as_ref().with_extension("bak"),
                Self::read_encryption_key(),
            )
        } else {
            log::info!("Encrypted cookie store does not existing on disk, creating new one");
            CookieStore::new()
        };

        Ok(Self {
            store: RwLock::new(store),
            path: path.as_ref().to_path_buf(),
        })
    }

    fn load<P: AsRef<Path>>(path: P, key: anyhow::Result<Option<Key>>) -> CookieStore {
        log::debug!(
            "Loading encrypted cookie store from disk: {}",
            path.as_ref().display()
        );
        match fs::read(path.as_ref()) {
            Ok(encrypted) => {
                // Not a corrupted file: the key may be readable again on the next start.
                let key = match key {
                    Ok(Some(key)) => key,
                    unavailable => {
                        if let Err(err) = unavailable {
                            log::error!("{err:#}");
                        }
                        log::warn!("No encryption key, leaving the cookie store on disk");
                        return CookieStore::new();
                    }
                };

                log::trace!("Decrypting cookie store");
                match Self::decrypt_store(&key, encrypted).context("Failed to decrypt cookie store")
                {
                    Ok(store) => store,
                    Err(err) => {
                        log::error!("Failed to decrypt cookie store: {err}");
                        log::warn!("Resetting cookie store, re-authentication will be required");

                        let corrupted_path = path.as_ref().with_extension("corrupted");
                        if let Err(err) = fs::rename(path.as_ref(), corrupted_path.as_path()) {
                            log::warn!("Failed to preserve corrupted cookie store: {err}");
                            fs::remove_file(corrupted_path).ok();
                        }

                        if let Err(err) = secrets::remove(SecretKey::CookieStoreEncryptionKey) {
                            log::warn!("Failed to remove cookie store encryption key: {err}");
                        }

                        CookieStore::new()
                    }
                }
            }
            Err(err) => {
                log::error!("Failed to read encrypted cookie store from disk: {err}");
                log::warn!("Resetting cookie store, re-authentication will be required");
                CookieStore::new()
            }
        }
    }

    pub fn save(&self) -> anyhow::Result<()> {
        log::debug!(
            "Saving encrypted cookie store to disk: {}",
            self.path.display()
        );
        let store = self
            .store
            .read()
            .map_err(|e| anyhow::anyhow!("Failed to lock cookie store: {e}"))?;

        log::trace!("Encrypting cookie store");
        let encrypted = Self::encrypt_store(&store).context("Failed to encrypt cookie store")?;

        if self.path.exists() {
            log::trace!("Backing up existing encrypted cookie store on disk");
            fs::copy(&self.path, self.path.with_extension("bak")).ok();
        }

        log::trace!("Writing encrypted cookie store to disk");
        fs::create_dir_all(self.path.parent().unwrap()).ok();

        fs::write(&self.path, encrypted)
            .context("Failed to write encrypted cookie store to disk")?;

        log::debug!("Saved encrypted cookie store to disk");
        Ok(())
    }

    pub fn clear(&self) -> anyhow::Result<()> {
        log::debug!("Clearing cookie store");
        let mut store = self
            .store
            .write()
            .map_err(|e| anyhow::anyhow!("Failed to lock cookie store: {e}"))?;

        store.clear();

        Ok(())
    }

    /// `None` if there is no usable key. Some keyrings, KWallet among them, also answer like
    /// that while locked, so only saving may create one.
    fn read_encryption_key() -> anyhow::Result<Option<Key>> {
        // E2E runs unsigned rebuilds, which the macOS keychain answers with a prompt nobody sees.
        if cfg!(feature = "e2e") {
            return Ok(Some(Key::from([0xE2; 32])));
        }

        let key = secrets::get_binary(SecretKey::CookieStoreEncryptionKey)
            .context("Failed to get cookie store encryption key")?;
        Ok(key.and_then(|key| {
            Key::try_from(key.as_slice())
                .inspect_err(|_| {
                    log::error!("Stored cookie store encryption key has invalid length");
                })
                .ok()
        }))
    }

    fn get_or_generate_encryption_key() -> anyhow::Result<Key> {
        if let Some(key) = Self::read_encryption_key()? {
            return Ok(key);
        }

        log::info!("Generating new cookie store encryption key");
        let key = Key::generate();
        secrets::set_binary(SecretKey::CookieStoreEncryptionKey, key.as_ref())
            .context("Failed to save cookie store encryption key")?;
        Ok(key)
    }

    fn decrypt_store(key: &Key, encrypted: Vec<u8>) -> anyhow::Result<CookieStore> {
        if encrypted.len() < NONCE_SIZE {
            anyhow::bail!(
                "Encrypted cookie store content is too short ({} bytes), expected at least {} bytes",
                encrypted.len(),
                NONCE_SIZE
            );
        }

        let (nonce, ciphertext) = encrypted.split_at(NONCE_SIZE);
        let nonce = Nonce::try_from(nonce)
            .map_err(|e| anyhow::anyhow!(e))
            .context("Failed to parse nonce")?;
        let cipher = ChaCha20Poly1305::new(key);

        let decrypted = cipher
            .decrypt(&nonce, ciphertext)
            .map_err(|e| anyhow::anyhow!(e))
            .context("Failed to decrypt cookie store")?;

        let reader = std::io::BufReader::new(decrypted.as_slice());
        cookie_store::serde::json::load(reader)
            .map_err(|e| anyhow::anyhow!(e))
            .context("Failed to deserialize cookie store")
    }

    fn encrypt_store(store: &CookieStore) -> anyhow::Result<Vec<u8>> {
        let key = Self::get_or_generate_encryption_key()?;
        let cipher = ChaCha20Poly1305::new(&key);
        let nonce = Nonce::generate();

        let mut writer = std::io::BufWriter::new(Vec::new());
        cookie_store::serde::json::save(store, &mut writer)
            .map_err(|e| anyhow::anyhow!(e))
            .context("Failed to serialize cookie store")?;

        let encrypted = cipher
            .encrypt(&nonce, writer.buffer())
            .map_err(|e| anyhow::anyhow!(e))
            .context("Failed to encrypt cookie store")?;

        let mut output = nonce.to_vec();
        output.extend(&encrypted);

        Ok(output)
    }
}

impl reqwest::cookie::CookieStore for SecureCookieStore {
    fn set_cookies(&self, cookie_headers: &mut dyn Iterator<Item = &HeaderValue>, url: &Url) {
        let mut store = self.store.write().expect("Failed to lock cookie store");

        let cookies = cookie_headers.filter_map(|val| {
            std::str::from_utf8(val.as_bytes())
                .map_err(RawCookieParseError::from)
                .and_then(RawCookie::parse)
                .map(|c| c.into_owned())
                .ok()
        });

        store.store_response_cookies(cookies, url);
    }

    fn cookies(&self, url: &Url) -> Option<HeaderValue> {
        let store = self.store.read().expect("Failed to lock cookie store");

        let s = store
            .get_request_values(url)
            .map(|(name, value)| format!("{name}={value}"))
            .collect::<Vec<_>>()
            .join("; ");

        if s.is_empty() {
            return None;
        }

        HeaderValue::from_str(s.as_str()).ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn store_without_a_readable_key_is_left_on_disk() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(".cookies");
        fs::write(&path, b"encrypted store").unwrap();

        SecureCookieStore::load(&path, Ok(None));
        SecureCookieStore::load(&path, Err(anyhow::anyhow!("unlock prompt dismissed")));

        assert_eq!(fs::read(&path).unwrap(), b"encrypted store");
    }
}
