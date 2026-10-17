; Broadcast Studio — custom NSIS hooks

; 0.8.1 and earlier used the assisted installer, where a user could pick "install for all users"
; (Program Files, registered under HKLM). The one-click installer is per-user only, so updating such
; a machine would leave a second copy. When an all-users install exists and this user has no
; per-user one, offer to remove the old copy first. User data (%APPDATA%\ne-broadcast-suite) is
; never touched: deleteAppDataOnUninstall is false. In a silent update (/S) the default is OK.
!macro customInit
  ReadRegStr $0 HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
  ReadRegStr $1 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
  ${If} $0 != ""
  ${AndIf} $1 == ""
    ReadRegStr $2 HKLM "${UNINSTALL_REGISTRY_KEY}" QuietUninstallString
    ${If} $2 != ""
      MessageBox MB_OKCANCEL|MB_ICONINFORMATION "An older copy (NE Broadcast Suite) is installed for all users in:$\r$\n$0$\r$\n$\r$\nThis version installs for your Windows account. Press OK to remove the old copy first (Windows may ask for permission). Your shows, teams and settings are kept." /SD IDOK IDCANCEL ne_keep_old
      ExecWait '$2'
      ne_keep_old:
    ${EndIf}
  ${EndIf}
!macroend

!macro customInstall
!macroend

!macro customUnInstall
!macroend
