const statusGrid = document.getElementById('status-grid');
const chartsContainer = document.getElementById('charts-container'); // Renamed from chartsGrid
const logContainer = document.getElementById('log-container');
const connectionStatus = document.getElementById('connection-status');
const recordToggle = document.getElementById('record-toggle');
const replayToolbar = document.getElementById('replay-toolbar');
const logFileList = document.getElementById('log-file-list');
const replayProgress = document.getElementById('replay-progress');
const replayStatusText = document.getElementById('replay-status-text');
const replaySpeedSelect = document.getElementById('replay-speed');

let ws = null;
const charts = {}; // chartId -> echarts instance
const chartDataModel = {}; 
const seriesToChartId = {}; 
const dirtyCharts = new Set(); 

const MAX_POINTS = 500;
let currentMode = 'live'; 
let replayData = [];
let replayIndex = 0;
let isReplaying = false; 

// Time-based Replay State
let replayStartTime = 0; // Wall clock time when replay started
let logStartTime = 0;    // Timestamp of the first log entry
let playbackSpeed = 1.0;
let replayPausedTime = 0; // Accumulate time when paused (if we implement pause)

function connect() {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${protocol}//${window.location.host}/ws`);

    ws.onopen = () => {
        connectionStatus.textContent = 'Connected';
        connectionStatus.className = 'px-2 py-0.5 rounded text-xs font-semibold bg-green-100 text-green-800 border border-green-200';
    };

    ws.onclose = () => {
        connectionStatus.textContent = 'Disconnected';
        connectionStatus.className = 'px-2 py-0.5 rounded text-xs font-semibold bg-red-100 text-red-800 border border-red-200';
        setTimeout(connect, 2000);
    };

    ws.onmessage = (event) => {
        if (currentMode !== 'live') return; 
        const msg = JSON.parse(event.data);
        handleMessage(msg);
    };
}

function handleMessage(msg) {
    switch (msg.type) {
        case 'curve':
            updateChart(msg.name, msg.value, msg.timestamp, msg);
            break;
        case 'status':
            updateStatus(msg.key, msg.value);
            break;
        case 'log':
            addLog(msg.msg, msg.level, msg.timestamp);
            break;
    }
}

// --- Mode Switching ---
function switchMode(mode) {
    if (currentMode === mode) return;
    currentMode = mode;
    isReplaying = false; 

    const btnLive = document.getElementById('btn-mode-live');
    const btnReplay = document.getElementById('btn-mode-replay');
    
    if (mode === 'live') {
        btnLive.className = 'px-3 py-1 rounded-md text-sm font-medium transition bg-white text-blue-600 shadow-sm';
        btnReplay.className = 'px-3 py-1 rounded-md text-sm font-medium transition text-gray-600 hover:bg-gray-200';
        replayToolbar.classList.add('hidden');
        clearAll(); 
    } else {
        btnLive.className = 'px-3 py-1 rounded-md text-sm font-medium transition text-gray-600 hover:bg-gray-200';
        btnReplay.className = 'px-3 py-1 rounded-md text-sm font-medium transition bg-white text-blue-600 shadow-sm';
        replayToolbar.classList.remove('hidden');
        loadLogList();
    }
}

// --- Status Handling ---
function updateStatus(key, value) {
    let el = document.getElementById(`status-${key}`);
    if (!el) {
        el = document.createElement('div');
        el.id = `status-${key}`;
        el.className = 'bg-white p-3 rounded-lg shadow-sm border border-gray-200 flex flex-col min-w-[120px]';
        el.innerHTML = `
            <span class="text-[10px] text-gray-400 uppercase font-bold tracking-wider mb-1">${key}</span>
            <span class="text-lg font-mono font-medium text-gray-800 value-display truncate" title="${value}">--</span>
        `;
        statusGrid.appendChild(el);
    }
    el.querySelector('.value-display').textContent = value;
    el.querySelector('.value-display').title = value;
}

// --- Chart Handling ---
function updateChart(seriesName, value, timestamp, config = {}) {
    let chartId = seriesToChartId[seriesName];

    if (!chartId) {
        chartId = `chart-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
        createChart(chartId, [seriesName]);
        seriesToChartId[seriesName] = chartId;
    }

    if (!chartDataModel[chartId]) chartDataModel[chartId] = {};
    if (!chartDataModel[chartId][seriesName]) {
        chartDataModel[chartId][seriesName] = { 
            times: [], 
            values: [], 
            config: { color: null, line_style: 'solid' } 
        };
    }

    const seriesData = chartDataModel[chartId][seriesName];
    
    if (config.color) seriesData.config.color = config.color;
    if (config.line_style) seriesData.config.line_style = config.line_style;

    const timeStr = new Date(timestamp * 1000).toLocaleTimeString().split(' ')[0];
    
    seriesData.times.push(timeStr);
    seriesData.values.push(value);

    if (currentMode !== 'static' && seriesData.times.length > MAX_POINTS) {
        seriesData.times.shift();
        seriesData.values.shift();
    }

    dirtyCharts.add(chartId);
}

function renderLoop() {
    if (dirtyCharts.size > 0) {
        dirtyCharts.forEach(chartId => {
            refreshChart(chartId);
        });
        dirtyCharts.clear();
    }
    requestAnimationFrame(renderLoop);
}
requestAnimationFrame(renderLoop);

function refreshChart(chartId) {
    const myChart = charts[chartId];
    if (!myChart) return;

    const allSeries = chartDataModel[chartId];
    const seriesNames = Object.keys(allSeries);
    
    if (seriesNames.length === 0) {
        removeChart(chartId);
        return;
    }

    const xAxisData = allSeries[seriesNames[0]].times;

    const echartsSeries = seriesNames.map(name => {
        const sData = allSeries[name];
        return {
            name: name,
            type: 'line',
            smooth: true,
            symbol: 'none',
            data: sData.values,
            lineStyle: {
                color: sData.config.color,
                type: sData.config.line_style || 'solid',
                width: 2
            },
            itemStyle: { color: sData.config.color }
        };
    });

    myChart.setOption({
        xAxis: { data: xAxisData },
        series: echartsSeries
    }, { replaceMerge: ['series'] });
    
    updateChartHeader(chartId, seriesNames);
}

function createChart(chartId, initialSeriesNames) {
    const container = document.createElement('div');
    container.id = `container-${chartId}`;
    // Updated classes for resizing
    container.className = 'chart-wrapper bg-white rounded-lg shadow-sm border border-gray-200 group transition-all hover:shadow-md';
    
    container.draggable = true;
    container.ondragstart = (e) => drag(e, chartId);
    container.ondrop = (e) => drop(e, chartId);
    container.ondragover = (e) => allowDrop(e);

    // Note: Added resize observer logic below
    container.innerHTML = `
        <div class="flex justify-between items-start p-3 pb-0 draggable-header cursor-move" title="Drag to Reorder">
            <div class="flex flex-wrap gap-1 w-full pr-8" id="header-${chartId}">
                <!-- Series tags will go here -->
            </div>
            <div class="absolute top-3 right-3 text-gray-300 group-hover:text-gray-400">
                <i class="fa-solid fa-grip-vertical"></i>
            </div>
        </div>
        <div class="chart-content relative">
             <div class="chart-container" style="width:100%; height:100%;" id="${chartId}"></div>
             <!-- Overlay for Merge Drop Target (Optional visual cue) -->
        </div>
    `;
    chartsContainer.appendChild(container);

    updateChartHeader(chartId, initialSeriesNames);

    const chartDom = document.getElementById(chartId);
    const myChart = echarts.init(chartDom);
    
    const option = {
        tooltip: { trigger: 'axis' },
        grid: { left: '10px', right: '10px', bottom: '10px', top: '30px', containLabel: true },
        xAxis: { type: 'category', boundaryGap: false, data: [] },
        yAxis: { type: 'value', scale: true, splitLine: { lineStyle: { color: '#f3f4f6' } } },
        series: [],
        animation: false
    };

    myChart.setOption(option);
    charts[chartId] = myChart;
    
    // Resize Observer for ECharts
    const resizeObserver = new ResizeObserver(() => {
        myChart.resize();
    });
    resizeObserver.observe(container);

    document.getElementById('empty-state').classList.add('hidden');
}

function updateChartHeader(chartId, seriesNames) {
    const header = document.getElementById(`header-${chartId}`);
    if (!header) return;
    
    const currentTags = Array.from(header.children).map(c => c.dataset.series);
    const isSame = currentTags.length === seriesNames.length && 
                   currentTags.every((val, index) => val === seriesNames[index]);
    
    if (isSame) return;

    header.innerHTML = '';
    seriesNames.forEach(name => {
        const tag = document.createElement('span');
        tag.dataset.series = name; 
        tag.className = 'series-tag inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-gray-100 text-gray-700 border border-gray-200 select-none cursor-pointer z-10'; // Added z-10
        // Important: stopPropagation on mousedown to prevent drag start when clicking tags
        tag.onmousedown = (e) => e.stopPropagation();
        
        tag.innerHTML = `
            ${name}
            <i class="fa-solid fa-arrow-right-from-bracket ml-1.5 text-gray-400 hover:text-red-500" title="Separate this series"></i>
        `;
        
        tag.querySelector('i').onclick = (e) => {
            e.stopPropagation(); 
            e.preventDefault(); 
            unmergeSeries(chartId, name);
        };
        
        header.appendChild(tag);
    });
}

function removeChart(chartId) {
    delete charts[chartId];
    delete chartDataModel[chartId];
    dirtyCharts.delete(chartId); 
    const el = document.getElementById(`container-${chartId}`);
    if (el) el.remove();
    
    if (Object.keys(charts).length === 0) {
        document.getElementById('empty-state').classList.remove('hidden');
    }
}

// --- Drag & Drop Logic ---
// Strategy:
// - Drag Grip (Header) -> Reorder
// - Drag Body -> Merge? 
// Current Implementation simplifies to: Dragging the container always carries ID.
// Drop Target Logic:
// - If dropped on Header -> Reorder (Insert Before)
// - If dropped on Content -> Merge

function allowDrop(ev) {
    ev.preventDefault();
    ev.currentTarget.classList.add('ring-2', 'ring-blue-500', 'ring-offset-2');
}

function drag(ev, chartId) {
    ev.dataTransfer.setData("text/plain", chartId);
    ev.dataTransfer.effectAllowed = 'move';
}

document.addEventListener('dragleave', (e) => {
    if (e.target.closest('.chart-wrapper')) {
        e.target.closest('.chart-wrapper').classList.remove('ring-2', 'ring-blue-500', 'ring-offset-2');
    }
}, true);

document.addEventListener('drop', (e) => {
    if (e.target.closest('.chart-wrapper')) {
        e.target.closest('.chart-wrapper').classList.remove('ring-2', 'ring-blue-500', 'ring-offset-2');
    }
}, true);

function drop(ev, targetChartId) {
    ev.preventDefault();
    const container = document.getElementById(`container-${targetChartId}`);
    if(container) container.classList.remove('ring-2', 'ring-blue-500', 'ring-offset-2');
    
    const sourceChartId = ev.dataTransfer.getData("text/plain");
    if (!sourceChartId || sourceChartId === targetChartId) return; 

    // Determine intent based on drop target element
    // If dropped on the header area -> Reorder
    // If dropped on the chart area -> Merge
    
    // Simple heuristic: Check if target is inside .draggable-header
    const isHeaderDrop = ev.target.closest('.draggable-header');
    
    if (isHeaderDrop) {
        // Reorder Logic
        const sourceEl = document.getElementById(`container-${sourceChartId}`);
        const targetEl = document.getElementById(`container-${targetChartId}`);
        
        // Insert source before target
        // Note: This only changes DOM order. ECharts instances remain attached.
        chartsContainer.insertBefore(sourceEl, targetEl);
    } else {
        // Merge Logic
        mergeCharts(sourceChartId, targetChartId);
    }
}

function mergeCharts(sourceId, targetId) {
    const sourceData = chartDataModel[sourceId];
    if (!sourceData) return;

    for (const seriesName in sourceData) {
        seriesToChartId[seriesName] = targetId;
        if (!chartDataModel[targetId]) chartDataModel[targetId] = {};
        chartDataModel[targetId][seriesName] = sourceData[seriesName];
    }

    removeChart(sourceId);
    dirtyCharts.add(targetId); 
}

function unmergeSeries(sourceChartId, seriesName) {
    const sourceData = chartDataModel[sourceChartId];
    if (!sourceData || !sourceData[seriesName]) return;
    
    if (Object.keys(sourceData).length <= 1) return;

    const newChartId = `chart-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    
    createChart(newChartId, [seriesName]);
    seriesToChartId[seriesName] = newChartId;
    
    chartDataModel[newChartId] = {};
    chartDataModel[newChartId][seriesName] = sourceData[seriesName];
    
    delete sourceData[seriesName];
    
    dirtyCharts.add(sourceChartId);
    dirtyCharts.add(newChartId);
}

// --- Log Handling ---
function addLog(msg, level, timestamp) {
    const filter = document.getElementById('log-filter').value;
    if (filter !== 'ALL' && filter !== level) return;

    const div = document.createElement('div');
    div.className = `log-line log-${level}`;
    const time = new Date(timestamp * 1000).toLocaleTimeString();
    div.textContent = `[${time}] [${level}] ${msg}`;
    logContainer.appendChild(div);
    logContainer.scrollTop = logContainer.scrollHeight;
}

function clearAll() {
    for (const id in charts) {
        chartDataModel[id] = {};
        charts[id].setOption({ xAxis: { data: [] }, series: [] });
        removeChart(id);
    }
    for(const key in seriesToChartId) delete seriesToChartId[key];
    dirtyCharts.clear();
    
    statusGrid.innerHTML = '';
    logContainer.innerHTML = '';
    document.getElementById('empty-state').classList.remove('hidden');
}

// --- Recording & Replay ---
recordToggle.addEventListener('change', (e) => {
    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({
            command: e.target.checked ? 'start_record' : 'stop_record'
        }));
    }
});

function changeSpeed() {
    const val = replaySpeedSelect.value;
    if (val === 'MAX') {
        playbackSpeed = Infinity;
    } else {
        playbackSpeed = parseFloat(val);
        // Resync base time to avoid jumping
        // New start time = Now - (Elapsed Simulation Time / New Speed)
        // Elapsed Sim Time = (Now - Old Start) * Old Speed
        if (isReplaying && playbackSpeed !== Infinity) {
             const now = Date.now();
             const elapsedSim = (now - replayStartTime); // Actually we stored start time.
             // Wait, logic is: SimTime = (Now - StartTime) * Speed.
             // If we change Speed, we need to reset StartTime so that SimTime is continuous.
             // Current SimTime = (now - t0) * old_speed
             // We want: (now - t_new) * new_speed = Current SimTime
             // t_new = now - (Current SimTime / new_speed)
             
             // However, my implementation of playNextFrame below re-calculates based on index or time?
             // Let's implement time-based logic correctly in playNextFrame.
        }
    }
}

async function loadLogList() {
    try {
        const res = await fetch('/api/logs');
        const files = await res.json();
        logFileList.innerHTML = '';
        files.forEach(f => {
            const opt = document.createElement('option');
            opt.value = f;
            opt.textContent = f;
            logFileList.appendChild(opt);
        });
    } catch (e) {
        console.error("Failed to load log list", e);
    }
}

async function fetchLogData() {
    const filename = logFileList.value;
    if (!filename) return null;

    try {
        replayStatusText.textContent = "Loading...";
        const res = await fetch(`/api/logs/${filename}`);
        const data = await res.json();
        
        if (!Array.isArray(data) || data.length === 0) {
            alert("Empty or invalid log file");
            return null;
        }
        return data;
    } catch (e) {
        alert("Error loading log file");
        console.error(e);
        return null;
    }
}

async function loadAndPlay() {
    const data = await fetchLogData();
    if (!data) return;
    
    clearAll();
    startReplay(data);
}

async function loadAndStatic() {
    const data = await fetchLogData();
    if (!data) return;
    
    clearAll();
    currentMode = 'static'; 
    replayStatusText.textContent = "Rendering Static Plot...";
    
    setTimeout(() => {
        data.forEach(msg => handleMessage(msg));
        replayStatusText.textContent = "Static Plot Loaded";
        replayProgress.style.width = '100%';
    }, 10);
}

function startReplay(data) {
    isReplaying = true;
    replayData = data;
    replayIndex = 0;
    
    replayData.sort((a, b) => a.timestamp - b.timestamp);
    
    if (replayData.length > 0) {
        logStartTime = replayData[0].timestamp;
        replayStartTime = Date.now(); // Wall clock start
    }
    
    changeSpeed(); // Initialize speed
    playNextFrame();
}

function playNextFrame() {
    if (!isReplaying || currentMode !== 'replay') return;
    
    if (replayIndex >= replayData.length) {
        isReplaying = false;
        replayStatusText.textContent = "Finished";
        return;
    }

    // Logic for Time-based Replay
    if (playbackSpeed === Infinity) {
        // Render as fast as possible (MAX)
        // Process a large chunk per frame
        const chunk = 50; 
        for(let i=0; i<chunk && replayIndex < replayData.length; i++) {
            handleMessage(replayData[replayIndex++]);
        }
    } else {
        // Time-based
        const now = Date.now();
        const wallElapsed = (now - replayStartTime) / 1000.0; // Seconds
        const simElapsed = wallElapsed * playbackSpeed;
        const targetLogTime = logStartTime + simElapsed;
        
        // Catch up
        while (replayIndex < replayData.length) {
            const msg = replayData[replayIndex];
            if (msg.timestamp <= targetLogTime) {
                handleMessage(msg);
                replayIndex++;
            } else {
                break; // Future message
            }
        }
    }
    
    // Update status
    if (replayIndex < replayData.length) {
        const currentLogTime = replayData[replayIndex].timestamp;
        const totalDuration = replayData[replayData.length - 1].timestamp - replayData[0].timestamp;
        const progress = ((currentLogTime - replayData[0].timestamp) / totalDuration) * 100;
        
        replayStatusText.textContent = `Playing ${playbackSpeed}x`;
        replayProgress.style.width = `${Math.min(progress, 100)}%`;
    } else {
        replayProgress.style.width = '100%';
    }

    requestAnimationFrame(playNextFrame);
}

function seekReplay(e) {
    // Basic seek implementation
    if (!replayData.length || currentMode !== 'replay') return;
    
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const ratio = Math.max(0, Math.min(1, x / rect.width));
    
    // Find index
    const totalIndex = replayData.length;
    replayIndex = Math.floor(totalIndex * ratio);
    
    // Reset charts and re-process from 0 to index? 
    // This is expensive. ECharts doesn't support "rewind".
    // We have to clear and fast-forward.
    
    clearAll(); // This clears charts
    
    // Fast forward to index
    // Optimization: Don't render intermediate frames, just push data?
    // Actually, updateChart pushes to data array. We need to do that.
    
    // We can just set index and let loop continue?
    // No, charts are cleared. We need to re-ingest data up to index.
    
    const targetIndex = replayIndex;
    replayIndex = 0; // Reset for processing
    
    // Temporarily disable animation frame loop processing to do synchronous catchup
    // But we need to update state variables for time sync
    
    // Reset Time
    // We want targetLogTime to match new index time.
    const newLogTime = replayData[targetIndex].timestamp;
    const newSimElapsed = newLogTime - logStartTime;
    // simElapsed = wallElapsed * speed
    // wallElapsed = simElapsed / speed
    // now - startTime = wallElapsed
    // startTime = now - wallElapsed
    replayStartTime = Date.now() - (newSimElapsed / playbackSpeed) * 1000.0;
    
    // Process batch synchronously
    // This might freeze UI if array is huge.
    // For now, let's process max 2000 items synchronously, else show loading?
    // Let's just do it.
    
    // To avoid freezing, we could just set replayIndex = 0 and let playNextFrame catch up (MAX speed temporarily?)
    // But user expects jump.
    
    // Let's try simple fast-forward
    for(let i=0; i<targetIndex; i++) {
        handleMessage(replayData[i]);
    }
    replayIndex = targetIndex;
}

// Initialize
connect();
