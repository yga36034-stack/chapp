; Wine olmadan (Linux'ta da) tek dosyalık kurulum üretmek için: makensis build/elle-kurulum.nsi
Unicode true
Name "Chapp"
OutFile "..\dist\Chapp-Kurulum-1.0.0.exe"
InstallDir "$LOCALAPPDATA\Programs\Chapp"
RequestExecutionLevel user
SetCompressor /SOLID lzma
AutoCloseWindow true
Page instfiles
UninstPage uninstConfirm
UninstPage instfiles

Section
  SetOutPath "$INSTDIR"
  File /r "..\dist\win-unpacked\*.*"
  WriteUninstaller "$INSTDIR\Kaldir.exe"
  CreateShortcut "$SMPROGRAMS\Chapp.lnk" "$INSTDIR\Chapp.exe"
  CreateShortcut "$DESKTOP\Chapp.lnk" "$INSTDIR\Chapp.exe"
  WriteRegStr HKCU "Software\Classes\chapp" "" "URL:Chapp"
  WriteRegStr HKCU "Software\Classes\chapp" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\chapp\shell\open\command" "" '"$INSTDIR\Chapp.exe" "%1"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Chapp" "DisplayName" "Chapp"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Chapp" "UninstallString" '"$INSTDIR\Kaldir.exe"'
  Exec '"$INSTDIR\Chapp.exe"'
SectionEnd

Section "Uninstall"
  Delete "$SMPROGRAMS\Chapp.lnk"
  Delete "$DESKTOP\Chapp.lnk"
  DeleteRegKey HKCU "Software\Classes\chapp"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Chapp"
  RMDir /r "$INSTDIR"
SectionEnd
