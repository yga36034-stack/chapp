; Kurulumsuz tek dosya: kısayol ve kaldırıcı yok. İlk açılışta dosyaları bir kez açar, sonra doğrudan başlatır.
Unicode true
Name "Chapp"
OutFile "..\dist\Chapp.exe"
Icon "icon.ico"
RequestExecutionLevel user
SilentInstall silent
SetCompressor /SOLID lzma
!define DIR "$LOCALAPPDATA\ChappPortable\1.0.0"

Section
  IfFileExists "${DIR}\hazir" run
  Banner::show /NOUNLOAD "Chapp ilk kez hazırlanıyor, biraz bekle..."
  SetOutPath "${DIR}"
  File /r "..\dist\win-unpacked\*.*"
  FileOpen $0 "${DIR}\hazir" w
  FileClose $0
  Banner::destroy
run:
  SetOutPath "${DIR}"
  Exec '"${DIR}\Chapp.exe"'
SectionEnd
