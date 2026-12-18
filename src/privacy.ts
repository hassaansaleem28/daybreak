// Disable optional Omega telemetry before the SDK is imported, even on a configured host.
process.env.OMEGA_FI_TRACING = 'off';
process.env.OMEGA_FI_CAPTURE_CONTENT = 'false';
