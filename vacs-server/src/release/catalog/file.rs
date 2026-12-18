use crate::http::error::AppError;
use crate::release::catalog::{Catalog, ReleaseAsset, ReleaseMeta};
use anyhow::Context;
use async_trait::async_trait;
use parking_lot::RwLock;
use semver::Version;
use serde::Deserialize;
use std::fs;
use std::path::PathBuf;
use std::str::FromStr;
use vacs_protocol::http::version::{ReleaseChannel, ReleaseDownload};

#[derive(Debug)]
pub struct FileCatalog {
    path: PathBuf,
    stable: RwLock<Vec<ReleaseMeta>>,
    beta: RwLock<Vec<ReleaseMeta>>,
    rc: RwLock<Vec<ReleaseMeta>>,
}
impl FileCatalog {
    pub fn new(path: impl Into<PathBuf>) -> Result<Self, AppError> {
        let catalog = Self {
            path: path.into(),
            stable: Default::default(),
            beta: Default::default(),
            rc: Default::default(),
        };
        catalog.reload()?;
        Ok(catalog)
    }

    pub fn reload(&self) -> Result<(), AppError> {
        if !self.path.is_file() {
            tracing::warn!(
                path = %self.path.display(),
                "Release manifest not found, skipping reload"
            );
            return Ok(());
        }

        let bytes =
            fs::read(&self.path).with_context(|| format!("reading manifest {:?}", self.path))?;

        let manifest: ManifestPerChannel = toml::from_slice(&bytes).context("parsing manifest")?;

        let mut stable = assign_channel(ReleaseChannel::Stable, manifest.stable);
        let mut beta = assign_channel(ReleaseChannel::Beta, manifest.beta);
        let mut rc = assign_channel(ReleaseChannel::Rc, manifest.rc);

        validate_and_sort(&mut stable).context("stable channel")?;
        validate_and_sort(&mut beta).context("beta channel")?;
        validate_and_sort(&mut rc).context("rc channel")?;

        tracing::info!(
            catalog = "file",
            path = %self.path.display(),
            stable = stable.len(),
            beta = beta.len(),
            rc = rc.len(),
            "Release catalog reloaded"
        );

        {
            *self.stable.write() = stable;
            *self.beta.write() = beta;
            *self.rc.write() = rc;
        }

        Ok(())
    }
}

#[async_trait]
impl Catalog for FileCatalog {
    async fn list(&self, channel: ReleaseChannel) -> Result<Vec<ReleaseMeta>, AppError> {
        Ok(match channel {
            ReleaseChannel::Stable => self.stable.read().clone(),
            ReleaseChannel::Beta => self.beta.read().clone(),
            ReleaseChannel::Rc => self.rc.read().clone(),
        })
    }

    async fn load_signature(
        &self,
        _meta: &ReleaseMeta,
        asset: &ReleaseAsset,
    ) -> Result<String, AppError> {
        // Signatures are always present in the release manifest, so we can just return the value
        // right away without having to load it from the catalog.
        Ok(asset.signature.clone().unwrap_or_default())
    }

    async fn refresh(&self) -> Result<(), AppError> {
        self.reload()
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ManifestRelease {
    #[serde(default)]
    id: u64,
    version: Version,
    #[serde(default)]
    required: bool,
    #[serde(default)]
    notes: Option<String>,
    #[serde(default)]
    pub_date: Option<String>,
    #[serde(default)]
    assets: Vec<ReleaseAsset>,
}

#[derive(Deserialize)]
struct ManifestPerChannel {
    #[serde(default)]
    stable: Vec<ManifestRelease>,
    #[serde(default)]
    beta: Vec<ManifestRelease>,
    #[serde(default, alias = "dev")]
    rc: Vec<ManifestRelease>,
}

fn assign_channel(ch: ReleaseChannel, items: Vec<ManifestRelease>) -> Vec<ReleaseMeta> {
    items
        .into_iter()
        .map(|r| ReleaseMeta {
            downloads: r
                .assets
                .iter()
                .filter(|a| !a.name.is_empty())
                .map(|a| ReleaseDownload {
                    name: a.name.clone(),
                    url: a.url.clone(),
                })
                .collect(),
            id: r.id,
            version: r.version,
            channel: ch,
            required: r.required,
            notes: r.notes,
            pub_date: r.pub_date,
            assets: r.assets,
        })
        .collect()
}

fn validate_and_sort(v: &mut [ReleaseMeta]) -> anyhow::Result<()> {
    v.sort_by(|a, b| a.version.cmp(&b.version));

    for (i, release) in v.iter().enumerate() {
        if i > 0 && v[i - 1].version == release.version {
            anyhow::bail!("duplicate version {}", release.version);
        }
        if release.assets.is_empty() {
            tracing::warn!(
                channel = release.channel.as_str(),
                release_version = %release.version,
                "Release has no assets"
            );
        }
        if release.assets.iter().any(|a| a.signature.is_none()) {
            tracing::warn!(
                channel = release.channel.as_str(),
                release_version = %release.version,
                "Release has missing signature for one or more assets"
            );
        }
    }

    Ok(())
}

pub(super) fn default_catalog_path() -> PathBuf {
    PathBuf::from_str("releases.toml").expect("valid path")
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;
    use test_log::test;

    fn manifest(version: &str) -> String {
        format!(
            r#"
            [[stable]]
            version = "{version}"
            [[stable.assets]]
            target = "windows"
            arch = "x86_64"
            bundle_type = "msi"
            url = "https://example.invalid/vacs_{version}_x64.msi"
            signature = "sig"
            "#
        )
    }

    #[test(tokio::test)]
    async fn refresh_picks_up_manifest_changes() {
        let dir = tempfile::tempdir().expect("temp dir");
        let path = dir.path().join("releases.toml");
        fs::write(&path, manifest("1.0.0")).expect("write manifest");

        let catalog = FileCatalog::new(&path).expect("catalog");
        let before = catalog
            .list(ReleaseChannel::Stable)
            .await
            .expect("list before");
        assert_eq!(before.len(), 1);
        assert_eq!(before[0].version, Version::parse("1.0.0").unwrap());

        fs::write(&path, manifest("2.0.0")).expect("rewrite manifest");
        catalog.refresh().await.expect("refresh");

        let after = catalog
            .list(ReleaseChannel::Stable)
            .await
            .expect("list after");
        assert_eq!(after.len(), 1);
        assert_eq!(after[0].version, Version::parse("2.0.0").unwrap());
    }

    #[test(tokio::test)]
    async fn refresh_leaves_catalog_intact_when_manifest_is_missing() {
        let dir = tempfile::tempdir().expect("temp dir");
        let path = dir.path().join("releases.toml");
        fs::write(&path, manifest("1.0.0")).expect("write manifest");

        let catalog = FileCatalog::new(&path).expect("catalog");
        fs::remove_file(&path).expect("remove manifest");

        catalog.refresh().await.expect("refresh must not fail");

        let after = catalog
            .list(ReleaseChannel::Stable)
            .await
            .expect("list after");
        assert_eq!(after.len(), 1, "the previously loaded release is retained");
    }
}
