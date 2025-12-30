# TZ Plot

A lightweight visualization debugging tool for Python, designed for robot development and real-time data monitoring.

## Features

- **Real-time Plotting**: Visualize high-frequency data (forces, velocities, etc.) with minimal latency via WebSockets.
- **Drag & Drop Layout**: 
    - **Merge**: Drag one chart onto another to combine them in a single view.
    - **Unmerge**: Click the split icon on a series tag to separate it back into its own window.
    - **Reorder**: Drag chart headers to rearrange the grid.
    - **Resize**: Freely resize any chart window to fit your monitoring needs.
- **Advanced Replay System**:
    - **Time-Sync Playback**: Replay recorded logs with precise timestamp synchronization.
    - **Speed Control**: Adjust playback speed from 0.5x to 10x, or MAX speed.
    - **Static Plot**: Instantly render the entire log file for trend analysis.
- **Log Management**: Automatically saves session data to `logs/` directory in JSONL format.
- **Status Monitoring**: Display key-value status information (e.g., Control Mode, System State).
- **Zero Config**: Just import and print.

## Installation

1. Install dependencies:
   ```bash
   pip install -r requirements.txt
   ```

## Usage

### 1. Basic Setup
Import and initialize in your script. By default, it runs on port 8080.

```python
import tz_plot

# Start the server (non-blocking background thread)
tz_plot.init(port=8080)
```

### 2. Sending Data

**Plotting Curves**
```python
# Simple curve
tz_plot.tz_curve("Force_X", 12.5)

# Customized style (Color, Line Style)
tz_plot.tz_curve("Force_Z", 30.1, color="#ef4444", line_style="dashed")
```

**Updating Status**
```python
tz_plot.tz_status("Mode", "Impedance Control")
tz_plot.tz_status("System Time", "12.5 s")
```

**Logging Messages**
```python
tz_plot.tz_log("Controller started successfully", "INFO")
tz_plot.tz_log("Joint limit reached!", "ERROR")
```

### 3. Recording Logs
You can control recording from the UI (checkbox) or programmatically:

```python
# Start recording to a specific file in 'logs/' folder
tz_plot.tz_start_record("robot_test_01.jsonl")

# Stop recording
tz_plot.tz_stop_record()
```

## Dashboard Guide

Open your browser at `http://localhost:8080` (or the port you specified).

- **Live Mode**: Default view. Shows real-time data stream.
- **Replay Mode**: 
    1. Click "Replay" in the top bar.
    2. Select a log file from the dropdown.
    3. Use **Play** for time-synced playback or **Static** for full-view analysis.
    4. Drag the progress bar to seek specific times.
- **Layout**: 
    - Drag charts by their header to reorder.
    - Drag chart content area onto another chart to merge.
    - Drag bottom-right corner to resize.

## Project Structure

```text
tz_plot/
├── tz_plot/
│   ├── __init__.py      # Core backend logic
│   └── static/          # Frontend assets (HTML/JS/CSS)
├── logs/                # Generated log files (ignored by git)
├── demo.py              # Example usage script
├── requirements.txt     # Python dependencies
└── README.md            # This file
```
