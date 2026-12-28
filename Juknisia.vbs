' Peluncur Juknisia tanpa jendela terminal.
' Klik dua kali file ini (atau shortcut "Juknisia" di Desktop) untuk membuka aplikasi.
Option Explicit
Dim fso, sh, dir, exe, desk, lnk, s
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
exe = dir & "\node_modules\electron\dist\electron.exe"

' Belum terpasang lengkap: jalankan pemasang biasa supaya prosesnya kelihatan
If Not fso.FileExists(exe) Or Not fso.FolderExists(dir & "\node_modules\pdf-lib") Or Not fso.FileExists(dir & "\node_modules\.juknisia-deps-2") Then
  sh.Run """" & dir & "\jalankan.bat""", 1, False
  WScript.Quit
End If

' Buat shortcut "Juknisia" di Desktop (sekali saja)
desk = sh.SpecialFolders("Desktop")
lnk = desk & "\Juknisia.lnk"
If Not fso.FileExists(lnk) Then
  Set s = sh.CreateShortcut(lnk)
  s.TargetPath = "wscript.exe"
  s.Arguments = """" & WScript.ScriptFullName & """"
  s.WorkingDirectory = dir
  s.IconLocation = dir & "\src\renderer\assets\juknisia-app.ico"
  s.Description = "Juknisia - pembuat manual book otomatis"
  s.Save
End If

sh.CurrentDirectory = dir
sh.Run """" & exe & """ """ & dir & """", 1, False
