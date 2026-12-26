; What the Windows installer does besides Tauri's template (tauri.windows.conf.json): it tells File Explorer that the
; app for Markdown files changed, or Explorer may not offer Arkdo until the user next signs in (APP-7.2). The macro is
; the template's own (FileAssociation.nsh).

!macro NSIS_HOOK_POSTINSTALL
    !insertmacro UPDATEFILEASSOC
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
    !insertmacro UPDATEFILEASSOC
!macroend
