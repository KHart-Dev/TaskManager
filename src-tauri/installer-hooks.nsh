!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr HKCU "Software\Classes\AppUserModelId\${BUNDLEID}" "DisplayName" "${PRODUCTNAME}"
  WriteRegStr HKCU "Software\Classes\AppUserModelId\${BUNDLEID}" "IconUri" "$INSTDIR\${MAINBINARYNAME}.exe"
  WriteRegStr HKCU "Software\Classes\lattice-reminder" "" "URL:Lattice reminder"
  WriteRegStr HKCU "Software\Classes\lattice-reminder" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\lattice-reminder\shell\open\command" "" '$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\"'
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  DeleteRegValue HKCU "Software\Classes\AppUserModelId\${BUNDLEID}" "DisplayName"
  DeleteRegValue HKCU "Software\Classes\AppUserModelId\${BUNDLEID}" "IconUri"
  DeleteRegKey /ifempty HKCU "Software\Classes\AppUserModelId\${BUNDLEID}"
  DeleteRegKey HKCU "Software\Classes\lattice-reminder"
!macroend
