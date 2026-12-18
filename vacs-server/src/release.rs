pub mod catalog;
pub mod policy;

use crate::http::error::AppError;
use crate::release::catalog::file::FileCatalog;
use crate::release::catalog::{BundleType, Catalog, ReleaseAsset, ReleaseMeta};
use crate::release::policy::Policy;
use semver::Version;
use std::sync::Arc;
use vacs_protocol::http::version::{LatestRelease, Release, ReleaseChannel};

pub struct UpdateChecker {
    catalog: Arc<dyn Catalog>,
    policy: Policy,
}

impl UpdateChecker {
    pub fn new(catalog: Arc<dyn Catalog>, policy: Policy) -> Self {
        Self { catalog, policy }
    }

    pub async fn check(
        &self,
        channel: &ReleaseChannel,
        client_version: &Version,
        target: &String,
        arch: &String,
        bundle_type: &BundleType,
    ) -> Result<Option<Release>, AppError> {
        let visible = self.policy.visible_channels(channel);

        let mut newer: Vec<(ReleaseMeta, ReleaseAsset)> = Vec::new();
        for ch in &visible {
            for m in self.catalog.list(*ch).await? {
                if m.version > *client_version
                    && let Some(a) = m.assets.iter().find(|a| {
                        a.bundle_type == *bundle_type && a.target == *target && a.arch == *arch
                    })
                {
                    newer.push((m.clone(), a.clone()));
                }
            }
        }

        newer.sort_by(|(a, _), (b, _)| a.version.cmp(&b.version));
        let (meta, asset) = match newer.pop() {
            Some(pair) => pair,
            None => {
                tracing::debug!(
                    channel = channel.as_str(),
                    %client_version,
                    "No update found"
                );
                return Ok(None);
            }
        };

        let required = {
            let mut req = false;
            'outer: for ch in &visible {
                for m in self.catalog.list(*ch).await? {
                    if m.version > *client_version
                        && m.assets.iter().any(|a| {
                            a.bundle_type == *bundle_type && a.target == *target && a.arch == *arch
                        })
                        && (m.required || self.policy.is_required(ch, &m.version))
                    {
                        req = true;
                        break 'outer;
                    }
                }
            }
            req
        };

        let release = Release {
            version: meta.version.to_string(),
            notes: meta.notes.clone(),
            pub_date: meta.pub_date.clone(),
            url: asset.url.clone(),
            signature: self.catalog.load_signature(&meta, &asset).await?,
            required,
        };

        tracing::debug!(
            channel = channel.as_str(),
            %client_version,
            release_version = %release.version,
            required,
            "Update found"
        );
        Ok(Some(release))
    }

    /// The newest stable release that offers installers, for the landing page.
    pub async fn latest_stable(&self) -> Result<Option<LatestRelease>, AppError> {
        Ok(self
            .catalog
            .list(ReleaseChannel::Stable)
            .await?
            .into_iter()
            .filter(|m| !m.downloads.is_empty())
            .max_by(|a, b| a.version.cmp(&b.version))
            .map(|m| LatestRelease {
                version: m.version.to_string(),
                pub_date: m.pub_date,
                downloads: m.downloads,
            }))
    }

    /// Repopulate the release catalog, ignoring its cache TTL.
    pub async fn refresh_catalog(&self) -> Result<(), AppError> {
        self.catalog.refresh().await
    }

    pub fn is_compatible_protocol(&self, protocol_version: Version) -> bool {
        self.policy.is_compatible_protocol(&protocol_version)
    }
}

impl Default for UpdateChecker {
    fn default() -> Self {
        Self::new(
            Arc::new(FileCatalog::new("releases.toml").unwrap()),
            Policy::new("policy.toml").unwrap(),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn checker(manifest: &str) -> UpdateChecker {
        let mut manifest_file = tempfile::NamedTempFile::new().unwrap();
        manifest_file.write_all(manifest.as_bytes()).unwrap();
        let mut policy_file = tempfile::NamedTempFile::new().unwrap();
        writeln!(policy_file, "compatible_protocol_range = \"*\"").unwrap();
        UpdateChecker::new(
            Arc::new(FileCatalog::new(manifest_file.path()).unwrap()),
            Policy::new(policy_file.path()).unwrap(),
        )
    }

    fn release(version: &str) -> String {
        format!(
            r#"
[[stable]]
version = "{version}"

[[stable.assets]]
name = "vacs_{version}_x64-setup.exe"
target = "windows"
arch = "x86_64"
bundle_type = "nsis"
url = "https://example.test/vacs_{version}_x64-setup.exe"
signature = "sig"
"#
        )
    }

    #[tokio::test]
    async fn latest_stable_picks_the_highest_version() {
        let manifest = format!("{}{}", release("2.9.0"), release("3.0.0"));
        let latest = checker(&manifest).latest_stable().await.unwrap().unwrap();

        assert_eq!(latest.version, "3.0.0");
        assert_eq!(latest.downloads.len(), 1);
        assert_eq!(latest.downloads[0].name, "vacs_3.0.0_x64-setup.exe");
    }

    #[tokio::test]
    async fn latest_stable_is_none_without_releases() {
        assert!(checker("").latest_stable().await.unwrap().is_none());
    }
}
