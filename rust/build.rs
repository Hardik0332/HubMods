//! Gives the program its icon, its version and what Windows should know about it.

const MANIFEST: &str = r#"<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <trustInfo xmlns="urn:schemas-microsoft-com:asm.v3"><security><requestedPrivileges>
    <requestedExecutionLevel level="asInvoker" uiAccess="false"/>
  </requestedPrivileges></security></trustInfo>
  <compatibility xmlns="urn:schemas-microsoft-com:compatibility.v1"><application>
    <supportedOS Id="{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}"/>
  </application></compatibility>
  <application xmlns="urn:schemas-microsoft-com:asm.v3"><windowsSettings>
    <dpiAwareness xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">PerMonitorV2</dpiAwareness>
    <longPathAware xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">true</longPathAware>
  </windowsSettings></application>
</assembly>"#;

fn main() {
    println!("cargo:rerun-if-changed=../ui/icon.ico");
    let mut about = winresource::WindowsResource::new();
    about
        .set_icon("../ui/icon.ico")
        .set_manifest(MANIFEST)
        .set("CompanyName", "Hardik Rathod")
        .set("FileDescription", "HubMods")
        .set("ProductName", "HubMods")
        .set("OriginalFilename", "HubMods.exe")
        .set("LegalCopyright", "© 2026 Hardik Rathod. All rights reserved.");
    about.compile().expect("the Windows SDK has what it takes");
}
