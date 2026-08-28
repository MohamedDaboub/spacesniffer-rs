fn main() {
    // Manifeste Windows sur mesure : PerMonitorV2 déclaré dès le démarrage et
    // support des chemins de plus de 260 caractères (voir app.manifest).
    let windows = tauri_build::WindowsAttributes::new().app_manifest(include_str!("app.manifest"));
    tauri_build::try_build(tauri_build::Attributes::new().windows_attributes(windows))
        .expect("échec de tauri-build");
}
