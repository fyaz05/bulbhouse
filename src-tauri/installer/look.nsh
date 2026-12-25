; How the installer and uninstaller look: one dark window with the house, instead of a wizard with pages.
; Tauri includes this file before it declares its pages, so its page macros are replaced here by ours. Everything that
; really installs or removes something is still Tauri's own. The pictures come from `bun run installer`.

!define BULB_SKY 10231C
!define BULB_GROUND 0B1813
!define BULB_INK EEF3EA
!define BULB_MUTED A9C0B3
!define BULB_LAMP FFB874
!define BULB_WIDTH 640
!define BULB_HEIGHT 400
!define BULB_NEXT 0x408 ; asks the window for its next page

Var BulbScale   ; 96, 120, 144 or 192: the size the pictures are used at
Var BulbTitleFont
Var BulbFont
Var BulbSmallFont
Var BulbNoFont
Var BulbPage
Var BulbHouse
Var BulbGo      ; the big button, a picture; the real one is out of sight and answers to Enter
Var BulbGoCold
Var BulbGoHot
Var BulbIsHot
Var BulbCheck
Var BulbFolder
Var BulbOff
Var BulbSome
Var BulbOn
Var BulbFrame
Var BulbDesktop ; 1 to put a shortcut on the desktop
Var BulbOpen
Var BulbWas     ; the version that is installed already
Var BulbHeldPassive
Var BulbHeldUpdate

!macro BulbPx out value
  IntOp ${out} ${value} * $BulbScale
  IntOp ${out} ${out} / 96
!macroend
!macro BulbMake type x y w h text out
  !insertmacro BulbPx $1 ${x}
  !insertmacro BulbPx $2 ${y}
  !insertmacro BulbPx $3 ${w}
  !insertmacro BulbPx $4 ${h}
  ${NSD_Create${type}} $1 $2 $3 $4 "${text}"
  Pop ${out}
!macroend
!macro BulbWords type x y w h text font colour ground out
  !insertmacro BulbMake ${type} ${x} ${y} ${w} ${h} "${text}" ${out}
  SendMessage ${out} ${WM_SETFONT} ${font} 1
  SetCtlColors ${out} ${colour} ${ground}
!macroend
!macro BulbFontOf out px weight face
  !insertmacro BulbPx $1 -${px}
  System::Call 'gdi32::CreateFontW(i r1, i 0, i 0, i 0, i ${weight}, i 0, i 0, i 0, i 1, i 0, i 0, i 5, i 0, w "${face}") p .s'
  Pop ${out}
!macroend
!macro BulbFile name
  ${If} $BulbScale = 192
    File "/oname=$PLUGINSDIR\${name}.bmp" "${TAURIDIR}\installer\pictures\${name}-192.bmp"
  ${ElseIf} $BulbScale = 144
    File "/oname=$PLUGINSDIR\${name}.bmp" "${TAURIDIR}\installer\pictures\${name}-144.bmp"
  ${ElseIf} $BulbScale = 120
    File "/oname=$PLUGINSDIR\${name}.bmp" "${TAURIDIR}\installer\pictures\${name}-120.bmp"
  ${Else}
    File "/oname=$PLUGINSDIR\${name}.bmp" "${TAURIDIR}\installer\pictures\${name}-96.bmp"
  ${EndIf}
!macroend
!macro BulbPicture name out
  !insertmacro BulbFile ${name}
  System::Call 'user32::LoadImageW(p 0, w "$PLUGINSDIR\${name}.bmp", i 0, i 0, i 0, i 0x10) p .s'
  Pop ${out}
!macroend

; ---------- the same for installing and removing ----------
!macro BulbShared UN
  ; Once, before the window shows: its size, its colours, and none of the wizard's own parts.
  Function ${UN}BulbWindow
    InitPluginsDir
    StrCpy $BulbScale 96
    System::Call 'user32::GetDpiForWindow(p $HWNDPARENT) i .r0'
    ${If} $0 >= 192
      StrCpy $BulbScale 192
    ${ElseIf} $0 >= 144
      StrCpy $BulbScale 144
    ${ElseIf} $0 >= 120
      StrCpy $BulbScale 120
    ${EndIf}

    !insertmacro BulbFontOf $BulbTitleFont 32 600 "Segoe UI Semibold"
    !insertmacro BulbFontOf $BulbFont 16 400 "Segoe UI"
    !insertmacro BulbFontOf $BulbSmallFont 13 400 "Segoe UI"
    System::Call 'gdi32::CreateFontW(i -1, i 0, i 0, i 0, i 400, i 0, i 0, i 0, i 1, i 0, i 0, i 5, i 0, w "Segoe UI") p .s'
    Pop $BulbNoFont
    !insertmacro BulbPicture house-off $BulbOff
    !insertmacro BulbPicture house-some $BulbSome
    !insertmacro BulbPicture house-on $BulbOn

    ; a dark title bar; Windows 11 also takes its exact colour
    System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 20, *i 1, i 4)'
    System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 35, *i 0x1C2310, i 4)'
    SetCtlColors $HWNDPARENT "" ${BULB_SKY}

    ; out of sight, but still there: the real button keeps the focus, so Enter and screen readers work
    ${For} $5 1034 1046
      GetDlgItem $0 $HWNDPARENT $5
      ShowWindow $0 ${SW_HIDE}
    ${Next}
    GetDlgItem $0 $HWNDPARENT 1028
    ShowWindow $0 ${SW_HIDE}
    GetDlgItem $0 $HWNDPARENT 1256
    ShowWindow $0 ${SW_HIDE}
    ${For} $5 1 3
      GetDlgItem $0 $HWNDPARENT $5
      System::Call 'user32::SetWindowPos(p r0, p 0, i -3000, i -3000, i 0, i 0, i 0x15)'
    ${Next}

    !insertmacro BulbPx $3 ${BULB_WIDTH}
    !insertmacro BulbPx $4 ${BULB_HEIGHT}
    GetDlgItem $0 $HWNDPARENT 1018 ; where pages go
    System::Call 'user32::SetWindowPos(p r0, p 0, i 0, i 0, i r3, i r4, i 0x14)'

    ; the whole window, in the middle of the screen
    System::Call 'user32::GetWindowRect(p $HWNDPARENT, @ r5)'
    System::Call '*$5(i .r6, i .r7, i .r8, i .r9)'
    IntOp $R6 $8 - $6
    IntOp $R7 $9 - $7
    System::Call 'user32::GetClientRect(p $HWNDPARENT, @ r5)'
    System::Call '*$5(i, i, i .r8, i .r9)'
    IntOp $R6 $R6 - $8
    IntOp $R7 $R7 - $9
    IntOp $R6 $R6 + $3
    IntOp $R7 $R7 + $4
    System::Call 'user32::SystemParametersInfoW(i 0x30, i 0, @ r5, i 0)'
    System::Call '*$5(i .r6, i .r7, i .r8, i .r9)'
    IntOp $R8 $6 + $8
    IntOp $R8 $R8 - $R6
    IntOp $R8 $R8 / 2
    IntOp $R9 $7 + $9
    IntOp $R9 $R9 - $R7
    IntOp $R9 $R9 / 2
    System::Call 'user32::SetWindowPos(p $HWNDPARENT, p 0, i R8, i R9, i R6, i R7, i 0x14)'
  FunctionEnd

  Function ${UN}BulbNext
    Pop $0
    SendMessage $HWNDPARENT ${BULB_NEXT} 1 0
  FunctionEnd

  ; The big button brightens under the pointer.
  Function ${UN}BulbWatch
    System::Call 'user32::GetCursorPos(@ r1)'
    System::Call '*$1(i .r2, i .r3)'
    System::Call 'user32::WindowFromPoint(i r2, i r3) p .r0'
    StrCpy $4 0
    ${IfThen} $0 = $BulbGo ${|} StrCpy $4 1 ${|}
    ${If} $4 <> $BulbIsHot
      StrCpy $BulbIsHot $4
      ${If} $4 = 1
        SendMessage $BulbGo ${STM_SETIMAGE} ${IMAGE_BITMAP} $BulbGoHot
      ${Else}
        SendMessage $BulbGo ${STM_SETIMAGE} ${IMAGE_BITMAP} $BulbGoCold
      ${EndIf}
    ${EndIf}
  FunctionEnd
  Function ${UN}BulbStopWatching
    ${NSD_KillTimer} ${UN}BulbWatch
  FunctionEnd

  Function ${UN}BulbTick
    Pop $0
    SendMessage $BulbCheck ${BM_CLICK} 0 0
  FunctionEnd
!macroend

; A page of our own. The house and the ground go last: what is made first lies on top.
!macro BulbBegin
  nsDialogs::Create 1018
  Pop $BulbPage
  SetCtlColors $BulbPage "" ${BULB_SKY}
!macroend
!macro BulbButton UN name words
  !insertmacro BulbPicture ${name} $BulbGoCold
  !insertmacro BulbPicture ${name}-hot $BulbGoHot
  StrCpy $BulbIsHot 0
  !insertmacro BulbMake Bitmap 40 336 168 44 "" $BulbGo
  SendMessage $BulbGo ${STM_SETIMAGE} ${IMAGE_BITMAP} $BulbGoCold
  ${NSD_OnClick} $BulbGo ${UN}BulbNext
  SendMessage $mui.Button.Next ${WM_SETTEXT} 0 "STR:${words}"
!macroend
!macro BulbCheckbox UN y words
  !insertmacro BulbMake CheckBox 40 ${y} 15 20 "${words}" $BulbCheck
  System::Call 'uxtheme::SetWindowTheme(p $BulbCheck, w "DarkMode_Explorer", p 0)'
  SetCtlColors $BulbCheck ${BULB_INK} ${BULB_SKY}
  SendMessage $BulbCheck ${WM_SETFONT} $BulbNoFont 1 ; its own words are for screen readers: Windows would draw them in black
  !insertmacro BulbWords Label 64 ${y} 250 20 "${words}" $BulbSmallFont ${BULB_INK} ${BULB_SKY} $0
  ${NSD_AddStyle} $0 ${SS_NOTIFY}
  ${NSD_OnClick} $0 ${UN}BulbTick
!macroend
!macro BulbShow UN picture
  !insertmacro BulbMake Bitmap 320 124 300 240 "" $BulbHouse
  SendMessage $BulbHouse ${STM_SETIMAGE} ${IMAGE_BITMAP} ${picture}
  !insertmacro BulbMake Label 0 319 640 81 "" $0
  SetCtlColors $0 "" ${BULB_GROUND}
  ${NSD_CreateTimer} ${UN}BulbWatch 60
  nsDialogs::Show
!macroend

; The bar while something happens, on Tauri's own page.
!macro BulbProgress UN title picture
  Function ${UN}BulbWorking
    SetAutoClose true
    SetCtlColors $mui.InstFilesPage "" ${BULB_SKY}
    ShowWindow $mui.InstFilesPage.ShowLogButton ${SW_HIDE}
    ShowWindow $mui.InstFilesPage.Log ${SW_HIDE}
    !insertmacro BulbPx $3 ${BULB_WIDTH}
    !insertmacro BulbPx $4 ${BULB_HEIGHT}
    System::Call 'user32::SetWindowPos(p $mui.InstFilesPage, p 0, i 0, i 0, i r3, i r4, i 0x14)'

    !insertmacro BulbPx $1 40
    !insertmacro BulbPx $2 56
    !insertmacro BulbPx $3 280
    !insertmacro BulbPx $4 44
    System::Call 'user32::CreateWindowExW(i 0, w "STATIC", w "${title}", i 0x54000000, i r1, i r2, i r3, i r4, p $mui.InstFilesPage, p 0, p 0, p 0) p .r0'
    SendMessage $0 ${WM_SETFONT} $BulbTitleFont 1
    SetCtlColors $0 ${BULB_INK} ${BULB_SKY}

    !insertmacro BulbPx $2 116
    !insertmacro BulbPx $3 260
    !insertmacro BulbPx $4 6
    System::Call 'uxtheme::SetWindowTheme(p $mui.InstFilesPage.ProgressBar, w " ", w " ")'
    System::Call 'user32::SetWindowLongW(p $mui.InstFilesPage.ProgressBar, i -20, i 0)'
    SendMessage $mui.InstFilesPage.ProgressBar 0x409 0 0x74B8FF
    SendMessage $mui.InstFilesPage.ProgressBar 0x2001 0 0x303C1E
    System::Call 'user32::SetWindowPos(p $mui.InstFilesPage.ProgressBar, p 0, i r1, i r2, i r3, i r4, i 0x34)'

    !insertmacro BulbPx $2 134
    !insertmacro BulbPx $4 20
    System::Call 'user32::SetWindowPos(p $mui.InstFilesPage.Text, p 0, i r1, i r2, i r3, i r4, i 0x34)'
    SendMessage $mui.InstFilesPage.Text ${WM_SETFONT} $BulbSmallFont 1
    SetCtlColors $mui.InstFilesPage.Text ${BULB_MUTED} ${BULB_SKY}

    !insertmacro BulbPx $1 320
    !insertmacro BulbPx $2 124
    !insertmacro BulbPx $3 300
    !insertmacro BulbPx $4 240
    System::Call 'user32::CreateWindowExW(i 0, w "STATIC", w "", i 0x5400000E, i r1, i r2, i r3, i r4, p $mui.InstFilesPage, p 0, p 0, p 0) p .r0'
    SendMessage $0 ${STM_SETIMAGE} ${IMAGE_BITMAP} ${picture}
    System::Call 'user32::SetWindowPos(p r0, p 1, i 0, i 0, i 0, i 0, i 0x13)'
    !insertmacro BulbPx $2 319
    !insertmacro BulbPx $3 640
    !insertmacro BulbPx $4 81
    System::Call 'user32::CreateWindowExW(i 0, w "STATIC", w "", i 0x54000000, i 0, i r2, i r3, i r4, p $mui.InstFilesPage, p 0, p 0, p 0) p .r0'
    SetCtlColors $0 "" ${BULB_GROUND}
    System::Call 'user32::SetWindowPos(p r0, p 1, i 0, i 0, i 0, i 0, i 0x13)'
  FunctionEnd
!macroend
!macro BulbNoHooks
  !insertmacro MUI_UNSET MUI_PAGE_CUSTOMFUNCTION_PRE
  !insertmacro MUI_UNSET MUI_PAGE_CUSTOMFUNCTION_SHOW
  !insertmacro MUI_UNSET MUI_PAGE_CUSTOMFUNCTION_LEAVE
!macroend

; ---------- installing ----------
!define MUI_CUSTOMFUNCTION_GUIINIT BulbWindow
!define MUI_CUSTOMFUNCTION_UNGUIINIT un.BulbWindow

!macroundef MUI_PAGE_WELCOME
!macro MUI_PAGE_WELCOME
  !insertmacro BulbNoHooks
  !insertmacro MUI_PAGE_INIT
  !insertmacro BulbShared ""
  Page custom BulbStart BulbStartLeave " "

  Function BulbStart
    ${IfThen} $PassiveMode = 1 ${|} Abort ${|}
    ReadRegStr $BulbWas SHCTX "${UNINSTKEY}" "DisplayVersion"
    !insertmacro BulbBegin

    ${If} $BulbWas == ""
      !insertmacro BulbWords Label 40 56 420 44 "${PRODUCTNAME}" $BulbTitleFont ${BULB_INK} ${BULB_SKY} $0
      !insertmacro BulbWords Label 40 108 270 48 "Every light at home, on one screen." $BulbFont ${BULB_MUTED} ${BULB_SKY} $0
      !insertmacro BulbCheckbox "" 196 "Put it on the desktop"
      !insertmacro BulbWords Label 40 232 270 18 "$INSTDIR" $BulbSmallFont ${BULB_MUTED} ${BULB_SKY} $BulbFolder
      ${NSD_AddStyle} $BulbFolder 0x8000 ; a long path loses its middle, not its end
      !insertmacro BulbWords Link 40 252 130 20 "Change folder" $BulbSmallFont ${BULB_LAMP} ${BULB_SKY} $0
      ${NSD_OnClick} $0 BulbPick
      ${NSD_Check} $BulbCheck
      !insertmacro BulbButton "" install "Install"
    ${Else}
      nsis_tauri_utils::SemverCompare "${VERSION}" "$BulbWas"
      Pop $5
      !insertmacro BulbWords Label 40 56 420 44 "Welcome back" $BulbTitleFont ${BULB_INK} ${BULB_SKY} $0
      ${If} $5 = 0
        !insertmacro BulbWords Label 40 108 270 72 "${PRODUCTNAME} ${VERSION} is installed already. Your lights and settings stay as they are." $BulbFont ${BULB_MUTED} ${BULB_SKY} $0
      ${Else}
        !insertmacro BulbWords Label 40 108 270 72 "This replaces ${PRODUCTNAME} $BulbWas with ${VERSION}. Your lights and settings stay as they are." $BulbFont ${BULB_MUTED} ${BULB_SKY} $0
      ${EndIf}
      !insertmacro BulbCheckbox "" 204 "Put it on the desktop"
      ${If} ${FileExists} "$DESKTOP\${PRODUCTNAME}.lnk"
        ${NSD_Check} $BulbCheck
      ${EndIf}
      ${If} $5 = 1
        !insertmacro BulbButton "" update "Update"
      ${Else}
        !insertmacro BulbButton "" again "Install again"
      ${EndIf}
    ${EndIf}
    !insertmacro BulbShow "" $BulbOff
  FunctionEnd

  Function BulbPick
    Pop $0
    nsDialogs::SelectFolderDialog "Where should ${PRODUCTNAME} go?" "$INSTDIR"
    Pop $0
    ${If} $0 != error
    ${AndIf} $0 != ""
      ${GetFileName} "$0" $1
      ${If} $1 != "${PRODUCTNAME}" ; always a folder of its own, also in one that has other things
        StrCpy $1 $0 1 -1
        ${IfThen} $1 == "\" ${|} StrCpy $0 $0 -1 ${|}
        StrCpy $0 "$0\${PRODUCTNAME}"
      ${EndIf}
      StrCpy $INSTDIR $0
      ${NSD_SetText} $BulbFolder $INSTDIR
    ${EndIf}
  FunctionEnd

  Function BulbStartLeave
    Call BulbStopWatching
    ${NSD_GetState} $BulbCheck $BulbDesktop
    ; Tauri's next page asks whether to uninstall the old version first. Ours has said what happens, so that one is told
    ; it isn't needed; the page after it puts these back.
    StrCpy $BulbHeldPassive "$PassiveMode"
    StrCpy $BulbHeldUpdate "$UpdateMode"
    StrCpy $PassiveMode 1
    StrCpy $UpdateMode 1
  FunctionEnd
!macroend

!macroundef MUI_PAGE_DIRECTORY
!macro MUI_PAGE_DIRECTORY
  !insertmacro BulbNoHooks
  Page custom BulbCarryOn
  Function BulbCarryOn
    ${If} $BulbGo != "" ; our first page was there
      StrCpy $PassiveMode "$BulbHeldPassive"
      StrCpy $UpdateMode "$BulbHeldUpdate"
    ${EndIf}
    Abort
  FunctionEnd
!macroend

!macroundef MUI_PAGE_INSTFILES
!macro MUI_PAGE_INSTFILES
  !insertmacro BulbNoHooks
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW BulbWorking
  !insertmacro MUI_PAGE_INIT
  !insertmacro MUI_PAGEDECLARATION_INSTFILES
  !insertmacro BulbProgress "" "Moving in" $BulbOff
!macroend

!macroundef MUI_PAGE_FINISH
!macro MUI_PAGE_FINISH
  !insertmacro BulbNoHooks
  Page custom BulbReady BulbReadyLeave " "

  Function BulbReady
    ${IfThen} $PassiveMode = 1 ${|} Abort ${|}
    StrCpy $BulbOpen 1
    StrCpy $BulbFrame 0
    !insertmacro BulbBegin
    !insertmacro BulbWords Label 40 56 420 44 "Lights on" $BulbTitleFont ${BULB_INK} ${BULB_SKY} $0
    ${If} $BulbWas == ""
      !insertmacro BulbWords Label 40 108 270 72 "${PRODUCTNAME} is ready. Join the same Wi-Fi as your lights, and press Connect." $BulbFont ${BULB_MUTED} ${BULB_SKY} $0
    ${Else}
      !insertmacro BulbWords Label 40 108 270 72 "${PRODUCTNAME} ${VERSION} is ready. Everything is where you left it." $BulbFont ${BULB_MUTED} ${BULB_SKY} $0
    ${EndIf}
    !insertmacro BulbButton "" open "Open ${PRODUCTNAME}"
    !insertmacro BulbWords Link 228 349 70 20 "Not now" $BulbSmallFont ${BULB_MUTED} ${BULB_GROUND} $0
    ${NSD_OnClick} $0 BulbLater
    ${NSD_CreateTimer} BulbLight 260
    !insertmacro BulbShow "" $BulbOff
  FunctionEnd
  ; Room by room, the lights go on.
  Function BulbLight
    IntOp $BulbFrame $BulbFrame + 1
    ${If} $BulbFrame = 1
      SendMessage $BulbHouse ${STM_SETIMAGE} ${IMAGE_BITMAP} $BulbSome
    ${Else}
      SendMessage $BulbHouse ${STM_SETIMAGE} ${IMAGE_BITMAP} $BulbOn
      ${NSD_KillTimer} BulbLight
    ${EndIf}
  FunctionEnd
  Function BulbLater
    Pop $0
    StrCpy $BulbOpen 0
    SendMessage $HWNDPARENT ${BULB_NEXT} 1 0
  FunctionEnd
  Function BulbReadyLeave
    Call BulbStopWatching
    ${NSD_KillTimer} BulbLight
    ${If} $BulbOpen = 1
      Call RunMainBinary
    ${EndIf}
  FunctionEnd
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ${If} $BulbDesktop = 1
    Call CreateOrUpdateDesktopShortcut
  ${EndIf}
!macroend

; ---------- removing ----------
!macroundef MUI_UNPAGE_CONFIRM
!macro MUI_UNPAGE_CONFIRM
  !insertmacro BulbNoHooks
  !insertmacro MUI_UNPAGE_INIT
  !insertmacro BulbShared "un."
  UninstPage custom un.BulbAsk un.BulbAskLeave " "

  Function un.BulbAsk
    ${IfThen} $PassiveMode = 1 ${|} Abort ${|}
    !insertmacro BulbBegin
    !insertmacro BulbWords Label 40 56 420 44 "Remove ${PRODUCTNAME}?" $BulbTitleFont ${BULB_INK} ${BULB_SKY} $0
    !insertmacro BulbWords Label 40 108 270 72 "Your lights keep working with their own apps. Routines set here stop." $BulbFont ${BULB_MUTED} ${BULB_SKY} $0
    !insertmacro BulbCheckbox "un." 204 "Also delete my rooms, looks and routines"
    ${If} $DeleteAppDataCheckboxState = 1
      ${NSD_Check} $BulbCheck
    ${EndIf}
    !insertmacro BulbButton "un." remove "Remove"
    !insertmacro BulbWords Link 228 349 70 20 "Keep it" $BulbSmallFont ${BULB_MUTED} ${BULB_GROUND} $0
    ${NSD_OnClick} $0 un.BulbKeep
    !insertmacro BulbShow "un." $BulbOn
  FunctionEnd
  Function un.BulbKeep
    Pop $0
    SendMessage $HWNDPARENT ${WM_CLOSE} 0 0
  FunctionEnd
  Function un.BulbAskLeave
    Call un.BulbStopWatching
    ${NSD_GetState} $BulbCheck $DeleteAppDataCheckboxState
  FunctionEnd
!macroend

!macroundef MUI_UNPAGE_INSTFILES
!macro MUI_UNPAGE_INSTFILES
  !insertmacro BulbNoHooks
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW un.BulbWorking
  !insertmacro MUI_UNPAGE_INIT
  !insertmacro MUI_PAGEDECLARATION_INSTFILES
  !insertmacro BulbProgress "un." "Moving out" $BulbSome
  UninstPage custom un.BulbGone un.BulbStopWatching " "

  Function un.BulbGone
    ${IfThen} $PassiveMode = 1 ${|} Abort ${|}
    !insertmacro BulbBegin
    !insertmacro BulbWords Label 40 56 420 44 "Lights out" $BulbTitleFont ${BULB_INK} ${BULB_SKY} $0
    ${If} $DeleteAppDataCheckboxState = 1
      !insertmacro BulbWords Label 40 108 270 72 "${PRODUCTNAME} and everything you set up in it are gone." $BulbFont ${BULB_MUTED} ${BULB_SKY} $0
    ${Else}
      !insertmacro BulbWords Label 40 108 270 72 "${PRODUCTNAME} is removed. What you set up is kept, in case you come back." $BulbFont ${BULB_MUTED} ${BULB_SKY} $0
    ${EndIf}
    !insertmacro BulbButton "un." close "Close"
    !insertmacro BulbShow "un." $BulbOff
  FunctionEnd
!macroend
