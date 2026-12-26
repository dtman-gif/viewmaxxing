; Keep the current-user installer explicit about both user-facing shortcuts.
; Tauri still owns the application files and uninstall registry entries.
!macro NSIS_HOOK_POSTINSTALL
  SetShellVarContext current
  CreateDirectory "$SMPROGRAMS\Viewmaxxing"
  CreateShortCut "$DESKTOP\Viewmaxxing.lnk" "$INSTDIR\viewmaxxing.exe" "" "$INSTDIR\viewmaxxing.exe" 0
  CreateShortCut "$SMPROGRAMS\Viewmaxxing\Viewmaxxing.lnk" "$INSTDIR\viewmaxxing.exe" "" "$INSTDIR\viewmaxxing.exe" 0
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  SetShellVarContext current
  Delete "$DESKTOP\Viewmaxxing.lnk"
  Delete "$SMPROGRAMS\Viewmaxxing.lnk"
  Delete "$SMPROGRAMS\Viewmaxxing\Viewmaxxing.lnk"
  RMDir "$SMPROGRAMS\Viewmaxxing"
!macroend
