; electron-builder'ın şablonu ilk kurulumda varsayılan klasörü Windows'tan okurken yeni Windows 11'de çöküyor
; (multiUser.nsh > SHGetKnownFolderPath, 0xc0000005). Klasör kayıt defterinde hazır olunca o adım atlanır.
; /D ile ya da kurulum ekranında seçilen klasör yine geçerlidir.
!macro preInit
  !ifndef BUILD_UNINSTALLER
    ReadRegStr $0 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
    ${If} $0 == ""
      WriteRegStr HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation "$LocalAppData\Programs\${APP_FILENAME}"
    ${EndIf}
  !endif
!macroend

; Uygulama kaldırılınca bilgisayar açılışındaki başlatma kaydı da silinir (electron/autostart.cjs). Güncellemede korunur.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_ID}"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${APP_ID}"
    SetShellVarContext current
    Delete "$APPDATA\${APP_PACKAGE_NAME}\autostart.json"
    ${if} $installMode == "all"
      SetShellVarContext all
    ${endif}
  ${endif}
!macroend
