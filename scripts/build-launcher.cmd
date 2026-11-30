@echo off
setlocal
for %%I in ("%~dp0..") do set "ROOT=%%~fI"

set "CSC=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if not exist "%CSC%" set "CSC=%WINDIR%\Microsoft.NET\Framework\v4.0.30319\csc.exe"
if not exist "%CSC%" (
  echo ERROR: C# compiler not found. Install .NET Framework 4.x.
  exit /b 1
)

set "ICON=%ROOT%\public\icons\favicon.ico"
if not exist "%ICON%" (
  echo ERROR: Missing icon: %ICON%
  exit /b 1
)

"%CSC%" /nologo /target:winexe /platform:anycpu /optimize+ /warn:4 /r:System.Windows.Forms.dll /r:System.Drawing.dll /win32icon:"%ICON%" /out:"%ROOT%\miyar.exe" "%ROOT%\scripts\miyar-launcher.cs" > "%ROOT%\runtime\launcher-build.log" 2>&1
if errorlevel 1 (
  echo ERROR: Launcher build failed.
  exit /b 1
)

echo Built %ROOT%\miyar.exe
endlocal
