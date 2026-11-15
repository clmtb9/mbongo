@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Demarrage de l'application sur http://localhost:8501 ...
start "" /b powershell -NoProfile -Command "for($i=0;$i -lt 60;$i++){ try{ (New-Object Net.Sockets.TcpClient('localhost',8501)).Close(); Start-Process 'http://localhost:8501'; break }catch{ Start-Sleep 1 } }"
python -m streamlit run app.py --server.port 8501 --server.headless true
pause
