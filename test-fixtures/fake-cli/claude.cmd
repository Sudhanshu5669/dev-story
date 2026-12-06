@ECHO off
REM npm-style shim, resolved by server/launch.js without a shell
"%dp0%\node.exe" "%dp0%\claude.mjs" %*
