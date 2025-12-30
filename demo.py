import time
import math
import random
import tz_plot

def main():
    # 1. Initialize the tool
    tz_plot.init(port=8080)
    
    print("Simulation started. Open http://localhost:8080 to view.")
    
    # Optional: Start recording automatically with a custom name
    # tz_plot.tz_start_record("my_robot_test.jsonl")
    
    # Simulation variables
    t = 0
    modes = ["Idle", "Position Control", "Force Control", "Teaching"]
    current_mode = "Idle"
    
    try:
        while True:
            # --- Simulate 6D Force (Sine waves with phase shifts) ---
            fx = 10 * math.sin(t) + random.gauss(0, 0.5)
            fy = 10 * math.sin(t + 2) + random.gauss(0, 0.5)
            fz = 20 + 5 * math.sin(t * 0.5) + random.gauss(0, 1) # Has gravity offset
            
            tx = 2 * math.sin(t * 2)
            ty = 2 * math.cos(t * 2)
            tz = random.gauss(0, 0.1)
            
            # Send curves with styles
            # Fx and Fy will be solid lines (default)
            tz_plot.tz_curve("Fx", fx, color="#ef4444") # Red
            tz_plot.tz_curve("Fy", fy, color="#3b82f6") # Blue
            tz_plot.tz_curve("Fz", fz, color="#10b981", line_style="dashed") # Green dashed
            
            tz_plot.tz_curve("Tx", tx, color="#f59e0b") # Amber
            tz_plot.tz_curve("Ty", ty, color="#8b5cf6") # Purple
            tz_plot.tz_curve("Tz", tz, color="#6366f1", line_style="dotted") # Indigo dotted
            
            # --- Simulate Speed ---
            speed = abs(5 * math.sin(t * 0.2)) + random.random()
            tz_plot.tz_curve("Speed", speed, color="#000000")
            
            # --- Simulate Status Change ---
            if int(t * 10) % 100 == 0: # Change mode every 100 ticks (~5s)
                current_mode = random.choice(modes)
                tz_plot.tz_status("Control Mode", current_mode)
                tz_plot.tz_log(f"Mode changed to {current_mode}", "WARNING")
            
            tz_plot.tz_status("System Time", f"{t:.2f} s")
            
            # --- Random Logs ---
            if random.random() < 0.02:
                tz_plot.tz_log("Communication packet loss detected", "ERROR")
            elif random.random() < 0.05:
                tz_plot.tz_log(f"Cycle completed at {t:.2f}s", "INFO")
                
            time.sleep(0.05) # 20Hz
            t += 0.05
            
    except KeyboardInterrupt:
        print("Stopping simulation...")
        tz_plot.tz_stop_record()

if __name__ == "__main__":
    main()
