//! Tests for falling back to another device when a stream fails to start on
//! a device that is listed and has valid stream configs.

#![cfg(feature = "mock-audio")]

use tokio::sync::mpsc;
use vacs_audio::backend::mock::{MockBackend, MockBackendConfig, MockDeviceConfig};
use vacs_audio::device::{AudioBackendExt, DeviceType, Fallback, StreamDevice};
use vacs_audio::error::AudioError;
use vacs_audio::stream::capture::CaptureStream;
use vacs_audio::stream::playback::PlaybackStream;

fn device(name: &str, sample_rate: u32, channels: u16, fail_start: bool) -> MockDeviceConfig {
    MockDeviceConfig {
        name: name.to_string(),
        id: name.to_lowercase().replace(' ', "-"),
        min_sample_rate: sample_rate,
        max_sample_rate: sample_rate,
        channels,
        fail_start,
        no_stream_config: false,
    }
}

fn backend(output_devices: Vec<MockDeviceConfig>) -> MockBackend {
    MockBackend::new(MockBackendConfig {
        host_name: "TestHost".to_string(),
        input_devices: vec![
            device("Broken Headset Mic", 48000, 1, true),
            device("Builtin Mic", 48000, 1, false),
        ],
        output_devices,
    })
}

/// Starts a playback stream with fallback and returns the device it runs on,
/// whether that is a fallback, and every device a start was attempted on.
fn start_playback(
    backend: &MockBackend,
    preferred_device_id: Option<&str>,
    fallback: Fallback,
) -> (Result<(String, bool), AudioError>, Vec<String>) {
    let mut attempts = Vec::new();
    let result = backend
        .open(
            DeviceType::Output,
            None,
            preferred_device_id,
            None,
            fallback,
            |device: StreamDevice| {
                attempts.push(device.name());
                let (error_tx, _error_rx) = mpsc::channel(1);
                PlaybackStream::start(device, error_tx)
            },
        )
        .map(|(stream, is_fallback)| (stream.device_name(), is_fallback));
    (result, attempts)
}

#[test]
fn starts_on_preferred_device_without_fallback() {
    let backend = backend(vec![
        device("Speakers", 48000, 2, false),
        device("Headset", 48000, 2, false),
    ]);

    let (result, attempts) = start_playback(&backend, Some("headset"), Fallback::Allowed);

    assert_eq!(result.unwrap(), ("Headset".to_string(), false));
    assert_eq!(attempts, ["Headset"]);
}

#[test]
fn falls_back_to_default_when_preferred_fails_to_start() {
    let backend = backend(vec![
        device("Speakers", 48000, 2, false),
        device("Broken Headset", 44100, 1, true),
    ]);

    let (result, attempts) = start_playback(&backend, Some("broken-headset"), Fallback::Allowed);

    assert_eq!(result.unwrap(), ("Speakers".to_string(), true));
    assert_eq!(attempts, ["Broken Headset", "Speakers"]);
}

#[test]
fn falls_back_to_best_scored_device_when_default_fails_to_start() {
    let backend = backend(vec![
        device("Broken Headset", 44100, 1, true),
        device("Mono Speaker", 44100, 1, false),
        device("Stereo Speaker", 48000, 2, false),
    ]);

    let (result, attempts) = start_playback(&backend, None, Fallback::Allowed);

    assert_eq!(result.unwrap(), ("Stereo Speaker".to_string(), true));
    assert_eq!(attempts, ["Broken Headset", "Stereo Speaker"]);
}

#[test]
fn tries_each_device_once_when_preferred_and_default_fail() {
    let backend = backend(vec![
        device("Broken Default", 48000, 2, true),
        device("Broken Headset", 48000, 2, true),
        device("Speakers", 44100, 2, false),
    ]);

    let (result, attempts) = start_playback(&backend, Some("broken-headset"), Fallback::Allowed);

    assert_eq!(result.unwrap(), ("Speakers".to_string(), true));
    assert_eq!(attempts, ["Broken Headset", "Broken Default", "Speakers"]);
}

#[test]
fn returns_selected_device_error_without_trying_others_when_fallback_is_disallowed() {
    let backend = backend(vec![
        device("Speakers", 48000, 2, false),
        device("Broken Headset", 48000, 2, true),
    ]);

    let (result, attempts) = start_playback(&backend, Some("broken-headset"), Fallback::Never);

    assert!(matches!(result, Err(AudioError::DeviceNotAvailable)));
    assert_eq!(attempts, ["Broken Headset"]);
}

#[test]
fn returns_selected_device_error_when_no_device_starts() {
    let backend = backend(vec![
        device("Broken Default", 48000, 2, true),
        device("Broken Headset", 48000, 2, true),
    ]);

    let (result, attempts) = start_playback(&backend, Some("broken-headset"), Fallback::Allowed);

    assert!(matches!(result, Err(AudioError::DeviceNotAvailable)));
    assert_eq!(attempts, ["Broken Headset", "Broken Default"]);
}

#[tokio::test]
async fn falls_back_for_capture_streams() {
    let backend = backend(vec![device("Speakers", 48000, 2, false)]);

    let mut attempts = Vec::new();
    let (_capture, is_fallback) = backend
        .open(
            DeviceType::Input,
            None,
            None,
            None,
            Fallback::Allowed,
            |device| {
                attempts.push(device.name());
                let (error_tx, _error_rx) = mpsc::channel(1);
                CaptureStream::start(device, 1.0, 1.0, error_tx, true)
            },
        )
        .expect("capture should start on the working microphone");

    assert!(is_fallback);
    assert_eq!(attempts, ["Broken Headset Mic", "Builtin Mic"]);
}
