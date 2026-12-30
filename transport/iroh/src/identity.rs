use anyhow::{Context, Result, ensure};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use iroh::SecretKey;
use serde::{Deserialize, Serialize};
use std::{
    fs::{self, File, OpenOptions},
    io::{Read, Write},
    path::{Path, PathBuf},
};

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SavedIdentity {
    version: u8,
    secret_key: String,
    join_secret: String,
    udp_port: u16,
}

pub struct Identity {
    pub key: SecretKey,
    pub join_secret: [u8; 32],
    pub udp_port: u16,
    path: Option<PathBuf>,
    _lock: Option<File>,
}

pub fn decode_secret(value: &str) -> Result<[u8; 32]> {
    URL_SAFE_NO_PAD
        .decode(value)?
        .try_into()
        .map_err(|_| anyhow::anyhow!("Invalid secret length"))
}

fn private_file(path: &Path, exclusive: bool) -> Result<File> {
    let mut options = OpenOptions::new();
    options.read(true).write(true);
    if exclusive {
        options.create_new(true);
    } else {
        options.create(true).truncate(false);
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    Ok(options.open(path)?)
}

impl Identity {
    pub fn load(path: Option<PathBuf>, rotate: bool) -> Result<Self> {
        let mut identity = Self {
            key: SecretKey::generate(),
            join_secret: SecretKey::generate().to_bytes(),
            udp_port: 0,
            path,
            _lock: None,
        };
        let Some(path) = &identity.path else {
            return Ok(identity);
        };
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        let lock = private_file(&path.with_extension("lock"), false)?;
        lock.try_lock().context("Iroh identity is already in use")?;
        identity._lock = Some(lock);
        if path.exists() {
            let mut bytes = Vec::new();
            File::open(path)?.take(4097).read_to_end(&mut bytes)?;
            ensure!(bytes.len() <= 4096, "Identity file exceeds limit");
            let saved: SavedIdentity = serde_json::from_slice(&bytes)
                .context("Invalid Iroh identity; refusing to replace it")?;
            ensure!(saved.version == 1, "Unsupported identity version");
            identity.udp_port = saved.udp_port;
            if !rotate {
                identity.key = SecretKey::from_bytes(&decode_secret(&saved.secret_key)?);
                identity.join_secret = decode_secret(&saved.join_secret)?;
            }
        }
        identity.save()?;
        Ok(identity)
    }

    pub fn save(&self) -> Result<()> {
        let Some(path) = &self.path else {
            return Ok(());
        };
        let saved = SavedIdentity {
            version: 1,
            secret_key: URL_SAFE_NO_PAD.encode(self.key.to_bytes()),
            join_secret: URL_SAFE_NO_PAD.encode(self.join_secret),
            udp_port: self.udp_port,
        };
        let temporary = path.with_extension(format!("tmp-{}", std::process::id()));
        let result = (|| {
            let mut file = private_file(&temporary, true)?;
            file.write_all(&serde_json::to_vec(&saved)?)?;
            file.sync_all()?;
            fs::rename(&temporary, path)?;
            Ok(())
        })();
        if result.is_err() {
            let _ = fs::remove_file(&temporary);
        }
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn identity_is_exclusive_persistent_and_rotatable() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("identity.json");
        let first = Identity::load(Some(path.clone()), false).unwrap();
        let id = first.key.public();
        let secret = first.join_secret;
        assert!(Identity::load(Some(path.clone()), false).is_err());
        drop(first);
        let restored = Identity::load(Some(path.clone()), false).unwrap();
        assert_eq!(id, restored.key.public());
        assert_eq!(secret, restored.join_secret);
        drop(restored);
        let rotated = Identity::load(Some(path), true).unwrap();
        assert_ne!(id, rotated.key.public());
        assert_ne!(secret, rotated.join_secret);
    }
}
