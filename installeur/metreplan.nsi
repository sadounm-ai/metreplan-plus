; Installeur Windows de MétréPlan+ (NSIS, Unicode).
; Construit par installeur/construire.sh à partir du dossier installeur/build/app.

Unicode true
!include "MUI2.nsh"

!ifndef VERSION
  !define VERSION "0.2.0"
!endif
!define NOM "MétréPlan+"
!define EDITEUR "MétréPlan+"
!define CLE_DESINST "Software\Microsoft\Windows\CurrentVersion\Uninstall\MetrePlanPlus"

Name "${NOM} ${VERSION}"
OutFile "build\MetrePlanPlus-Setup-${VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\MetrePlanPlus"
InstallDirRegKey HKCU "Software\MetrePlanPlus" "Dossier"
RequestExecutionLevel user
SetCompressor /SOLID lzma
BrandingText "${NOM} — métré sur plans PDF"

!define MUI_ICON "icone.ico"
!define MUI_UNICON "icone.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Installation de ${NOM} ${VERSION}"
!define MUI_WELCOMEPAGE_TEXT "Cet assistant installe ${NOM}, application de métré sur plans PDF pilotée par la DPGF et contrôlée par le CCTP.$\r$\n$\r$\nTout est inclus (Node.js, serveur local, interface) : aucune autre installation n’est nécessaire et aucun droit administrateur n’est demandé.$\r$\n$\r$\nVos projets sont enregistrés dans %LOCALAPPDATA%\MetrePlanPlus et sont conservés lors d’une mise à jour."
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "Lancer ${NOM}"
!define MUI_FINISHPAGE_RUN_FUNCTION Lancer

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "French"

Function Lancer
  ExecShell "" "$WINDIR\System32\wscript.exe" '"$INSTDIR\MetrePlanPlus.vbs"'
FunctionEnd

Section "MétréPlan+" SecApp
  SectionIn RO
  ; Arrêt d'une version en cours d'exécution avant la mise à jour
  IfFileExists "$INSTDIR\node\node.exe" 0 +2
    nsExec::Exec '"$INSTDIR\node\node.exe" "$INSTDIR\lanceur.mjs" --arreter'
  RMDir /r "$INSTDIR\dist"
  RMDir /r "$INSTDIR\serveur"
  RMDir /r "$INSTDIR\node_modules"
  SetOutPath "$INSTDIR"
  File /r "build\app\*.*"
  File "icone.ico"

  CreateDirectory "$SMPROGRAMS\${NOM}"
  CreateShortcut "$SMPROGRAMS\${NOM}\${NOM}.lnk" "$WINDIR\System32\wscript.exe" '"$INSTDIR\MetrePlanPlus.vbs"' "$INSTDIR\icone.ico"
  CreateShortcut "$SMPROGRAMS\${NOM}\Arrêter ${NOM}.lnk" "$WINDIR\System32\wscript.exe" '"$INSTDIR\MetrePlanPlus.vbs" --arreter' "$INSTDIR\icone.ico"
  CreateShortcut "$SMPROGRAMS\${NOM}\Dossier des projets.lnk" "$LOCALAPPDATA\MetrePlanPlus"
  CreateShortcut "$SMPROGRAMS\${NOM}\Désinstaller ${NOM}.lnk" "$INSTDIR\Desinstaller.exe"
  CreateShortcut "$DESKTOP\${NOM}.lnk" "$WINDIR\System32\wscript.exe" '"$INSTDIR\MetrePlanPlus.vbs"' "$INSTDIR\icone.ico"

  WriteRegStr HKCU "Software\MetrePlanPlus" "Dossier" "$INSTDIR"
  WriteRegStr HKCU "${CLE_DESINST}" "DisplayName" "${NOM}"
  WriteRegStr HKCU "${CLE_DESINST}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${CLE_DESINST}" "Publisher" "${EDITEUR}"
  WriteRegStr HKCU "${CLE_DESINST}" "DisplayIcon" "$INSTDIR\icone.ico"
  WriteRegStr HKCU "${CLE_DESINST}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${CLE_DESINST}" "UninstallString" '"$INSTDIR\Desinstaller.exe"'
  WriteRegDWORD HKCU "${CLE_DESINST}" "NoModify" 1
  WriteRegDWORD HKCU "${CLE_DESINST}" "NoRepair" 1
  WriteUninstaller "$INSTDIR\Desinstaller.exe"
SectionEnd

Section "Uninstall"
  nsExec::Exec '"$INSTDIR\node\node.exe" "$INSTDIR\lanceur.mjs" --arreter'
  Sleep 800
  Delete "$DESKTOP\${NOM}.lnk"
  RMDir /r "$SMPROGRAMS\${NOM}"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${CLE_DESINST}"
  DeleteRegKey HKCU "Software\MetrePlanPlus"
  ; Les projets (%LOCALAPPDATA%\MetrePlanPlus) sont conservés volontairement
SectionEnd
