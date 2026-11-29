' Lance MétréPlan+ sans fenêtre de console
Set sh = CreateObject("WScript.Shell")
dossier = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
arg = ""
If WScript.Arguments.Count > 0 Then arg = " " & WScript.Arguments(0)
sh.Run """" & dossier & "\node\node.exe"" """ & dossier & "\lanceur.mjs""" & arg, 0, False
