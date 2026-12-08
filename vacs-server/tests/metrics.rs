// Alone in its binary: other tests would increment the counters on the global recorder.
use vacs_server::metrics::setup_prometheus_metric_layer;

#[test]
fn setup_registers_descriptions_and_zeroed_counters() {
    let (_layer, handle) = setup_prometheus_metric_layer();
    let rendered = handle.render();

    assert!(rendered.contains(
        "# HELP vacs_calls_conferences_total Total number of calls that grew beyond two joined participants"
    ));
    assert!(rendered.contains("vacs_calls_conferences_total 0"));
    assert!(rendered.contains("vacs_calls_link_reports_expired_total 0"));
    assert!(rendered.contains(r#"vacs_calls_link_reports_total{outcome="confirmed"} 0"#));
    assert!(rendered.contains(r#"vacs_calls_link_evictions_total{scope="whole_call"} 0"#));
    assert!(rendered.contains(r#"vacs_calls_link_evictions_total{scope="participant"} 0"#));
}
