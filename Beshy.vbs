' Starts Beshy without a console window.
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
extra = ""
If WScript.Arguments.Count > 0 Then If WScript.Arguments(0) = "--background" Then extra = " -Background"
root = fso.GetParentFolderName(WScript.ScriptFullName)
sh.Run "powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & root & "\start.ps1""" & extra, 0, False
