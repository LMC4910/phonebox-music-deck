@echo off
set "setup=%~dp0MusicDeckSetup.exe"
if not exist "%setup%" set "setup=%~dp0dist\MusicDeckSetup.exe"
"%setup%" --verify
pause
