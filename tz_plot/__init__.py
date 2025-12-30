import threading
import queue
import time
import json
import os
import glob
from typing import List, Dict, Any, Optional

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles
from fastapi.responses import HTMLResponse, JSONResponse
import uvicorn
import asyncio

# Global state
_data_queue = queue.Queue()
_server_thread = None
_recording = False
_log_file = None
_start_time = time.time()
_root_dir = os.path.join(os.getcwd(), "logs") # Default to 'logs' subdir

# Ensure default log dir exists
if not os.path.exists(_root_dir):
    os.makedirs(_root_dir)

# --- Server Logic ---
app = FastAPI()

class ConnectionManager:
    def __init__(self):
        self.active_connections: List[WebSocket] = []

    async def connect(self, websocket: WebSocket):
        await websocket.accept()
        self.active_connections.append(websocket)

    def disconnect(self, websocket: WebSocket):
        self.active_connections.remove(websocket)

    async def broadcast(self, message: str):
        for connection in self.active_connections:
            try:
                await connection.send_text(message)
            except:
                pass

manager = ConnectionManager()

@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await manager.connect(websocket)
    try:
        while True:
            # We listen for commands from client (e.g. start/stop record)
            data = await websocket.receive_text()
            msg = json.loads(data)
            process_command(msg)
    except WebSocketDisconnect:
        manager.disconnect(websocket)

def process_command(msg):
    global _recording, _log_file
    cmd = msg.get("command")
    if cmd == "start_record":
        start_recording(msg.get("filename"))
    elif cmd == "stop_record":
        stop_recording()

def start_recording(filename: str = None):
    global _recording, _log_file
    if _recording:
        return
        
    _recording = True
    if not filename:
        filename = f"log_{int(time.time())}.jsonl"
    
    # Ensure it ends with jsonl
    if not filename.endswith('.jsonl'):
        filename += '.jsonl'
        
    # Ensure root dir exists (in case it was deleted or changed)
    if not os.path.exists(_root_dir):
        os.makedirs(_root_dir)
        
    filepath = os.path.join(_root_dir, filename)
    _log_file = open(filepath, "a", encoding="utf-8")
    tz_log(f"Recording started: {filename}", "INFO")

def stop_recording():
    global _recording, _log_file
    if not _recording:
        return
        
    _recording = False
    if _log_file:
        _log_file.close()
        _log_file = None
    tz_log("Recording stopped", "INFO")

# Background task to push data from queue to websockets
async def broadcaster():
    while True:
        try:
            # Non-blocking get
            while not _data_queue.empty():
                item = _data_queue.get_nowait()
                json_str = json.dumps(item)
                
                # Broadcast to UI
                await manager.broadcast(json_str)
                
                # Record if enabled
                if _recording and _log_file:
                    _log_file.write(json_str + "\n")
                    _log_file.flush()
            
            await asyncio.sleep(0.01) # 100Hz refresh rate check
        except Exception as e:
            print(f"Broadcaster error: {e}")
            await asyncio.sleep(1)

@app.on_event("startup")
async def startup_event():
    asyncio.create_task(broadcaster())

# Mount static files
package_dir = os.path.dirname(os.path.abspath(__file__))
static_dir = os.path.join(package_dir, "static")
app.mount("/static", StaticFiles(directory=static_dir), name="static")

@app.get("/")
async def get():
    with open(os.path.join(static_dir, "index.html"), "r", encoding="utf-8") as f:
        return HTMLResponse(f.read())

@app.get("/api/logs")
async def list_logs():
    """List available log files in the current directory."""
    if not os.path.exists(_root_dir):
        return JSONResponse([])
        
    files = glob.glob(os.path.join(_root_dir, "*.jsonl"))
    # Sort by modification time, newest first
    files.sort(key=os.path.getmtime, reverse=True)
    return JSONResponse([os.path.basename(f) for f in files])

@app.get("/api/logs/{filename}")
async def get_log(filename: str):
    """Get content of a log file."""
    # Security check: filename should be a basename
    if os.path.dirname(filename):
        return JSONResponse({"error": "Invalid filename"}, status_code=400)
    
    filepath = os.path.join(_root_dir, filename)
    if not os.path.exists(filepath):
        return JSONResponse({"error": "File not found"}, status_code=404)
        
    data = []
    with open(filepath, 'r', encoding='utf-8') as f:
        for line in f:
            if line.strip():
                try:
                    data.append(json.loads(line))
                except:
                    pass
    return JSONResponse(data)

# --- Client API ---

def init(port=8080, host="0.0.0.0", root_dir=None):
    """
    Initialize and start the TZ Plot server in a background thread.
    Args:
        port: Web server port
        host: Web server host
        root_dir: Directory to save/load logs (defaults to ./logs)
    """
    global _server_thread, _root_dir
    if root_dir:
        _root_dir = root_dir
    
    # Ensure directory exists
    if not os.path.exists(_root_dir):
        os.makedirs(_root_dir)
        
    if _server_thread is not None:
        print("TZ Plot server is already running.")
        return

    def run_server():
        uvicorn.run(app, host=host, port=port, log_level="warning")

    _server_thread = threading.Thread(target=run_server, daemon=True)
    _server_thread.start()
    print(f"TZ Plot started at http://localhost:{port}")
    time.sleep(1)

def tz_print(name: str, value: Any, type: str = "curve", **kwargs):
    """
    Send data to the visualization tool.
    
    Args:
        name: Name of the curve or status key.
        value: The value to plot or display.
        type: 'curve', 'status', or 'log'.
        **kwargs: Additional parameters (e.g., color, style).
    """
    timestamp = time.time()
    msg = {
        "type": type,
        "name": name,
        "value": value,
        "timestamp": timestamp,
        **kwargs
    }
    
    # Special handling for log/status helper compatibility
    if type == "status":
        msg["key"] = name # Frontend expects 'key'
    
    _data_queue.put(msg)

def tz_curve(name: str, value: float, color: str = None, line_style: str = "solid"):
    """
    Helper for plotting curves.
    Args:
        name: Curve name
        value: Y value
        color: Hex color or standard color name
        line_style: 'solid', 'dashed', 'dotted'
    """
    kwargs = {}
    if color: kwargs['color'] = color
    if line_style: kwargs['line_style'] = line_style
    
    tz_print(name, value, type="curve", **kwargs)

def tz_status(key: str, value: Any):
    """Helper for updating status text."""
    tz_print(key, value, type="status")

def tz_log(msg: str, level: str = "INFO"):
    """Helper for logging."""
    timestamp = time.time()
    payload = {
        "type": "log",
        "msg": msg,
        "level": level,
        "timestamp": timestamp
    }
    _data_queue.put(payload)

def tz_start_record(filename: str = None):
    """Start recording logs programmatically."""
    msg = {"command": "start_record", "filename": filename}
    # We can process this directly instead of via websocket
    process_command(msg)

def tz_stop_record():
    """Stop recording logs programmatically."""
    process_command({"command": "stop_record"})
