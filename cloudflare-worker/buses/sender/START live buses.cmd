@echo off
title Puduvai Raksha - live buses
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0send-bus-positions.ps1"
pause
