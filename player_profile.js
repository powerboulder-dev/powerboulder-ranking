const PLAYER_COLORS = {
    "Tasso": "#DC143C", "Symeon": "#0000FF", "Seiko": "#888888",
    "Andre": "#00FF00", "Richi": "#FFD700", "Pedro": "#FF1493",
    "Alex": "#FFFFFF", "Koray": "#800080", "Moritz": "#FF8C00", "Furkan": "#808080"
};

let videosData = [];
let playerInfo = {};
let currentPlayer = "";
let playerPerformance = [];
let playerEloHistory = [];

const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) || window.innerWidth < 768;

async function initProfile() {
    const urlParams = new URLSearchParams(window.location.search);
    currentPlayer = urlParams.get('player') || 'Alex';

    videosData = await loadVideosData();
    playerInfo = await loadPlayerInfo();
    
    if (videosData.length === 0) return;

    setupHeader();
    calculatePlayerData();
    setupDateFilters();
    updateAllCharts();
    setupOpponentSelector();
    renderMatchHistory();
}

async function loadVideosData() {
    try {
        const response = await fetch('annotated_data.json');
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error loading videos data:', error);
        return [];
    }
}

async function loadPlayerInfo() {
    try {
        const response = await fetch('player_info.json');
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return await response.json();
    } catch (error) {
        console.error('Error loading player info:', error);
        return {};
    }
}

function setupHeader() {
    document.getElementById('player-name').textContent = currentPlayer.toUpperCase();
    
    const photo = document.getElementById('player-photo');
    photo.src = `profiles/${currentPlayer}.png`;
    photo.onerror = () => {
        photo.style.opacity = '0.1';
    };
}

function calculateBoulderPoints(performances) {
    const flashes = Object.values(performances).filter(p => p === "Flash").length;
    const tops = Object.values(performances).filter(p => p === "Top").length;
    const totalParticipants = Object.keys(performances).length;
    const successfulAscents = flashes + tops;

    let M = flashes === 1 && tops === 0 ? 2.0 : 
            successfulAscents > 0 ? 2.0 - (successfulAscents / totalParticipants) : 1.0;

    const points = {};
    for (const [participant, performance] of Object.entries(performances)) {
        let basePoints = performance === "Flash" ? 1.2 : performance === "Top" ? 1.0 : 0;
        points[participant] = basePoints * M;
    }
    return points;
}

function calculateVideoScores(video) {
    const totalScores = {};
    for (const boulder of video.boulders || []) {
        const boulderPoints = calculateBoulderPoints(boulder.performances || {});
        for (const [participant, points] of Object.entries(boulderPoints)) {
            totalScores[participant] = (totalScores[participant] || 0) + points;
        }
    }
    return totalScores;
}

function calculatePlayerData() {
    const INITIAL_ELO = 1500;
    const K = 16;
    
    // Calculate global ELO for all players (same as dashboard)
    const elo = {};
    const firstSeen = {};
    
    let wins = 0, flashes = 0, tops = 0, fails = 0, boulders = 0;
    playerEloHistory = [];
    playerPerformance = [];
    
    let cumulativeFlash = 0, cumulativeTop = 0, cumulativeFail = 0;

    const sortedVideos = [...videosData].sort((a, b) => 
        new Date(a.published_at) - new Date(b.published_at)
    );

    for (const video of sortedVideos) {
        const videoDate = video.published_at.split('T')[0];
        let participatedInVideo = false;

        // Initialize ELO for new players
        for (const boulder of video.boulders || []) {
            for (const participant in boulder.performances) {
                if (!firstSeen[participant]) {
                    firstSeen[participant] = true;
                    elo[participant] = INITIAL_ELO;
                }
            }
        }

        const videoScores = calculateVideoScores(video);
        const sortedScores = Object.entries(videoScores).sort((a, b) => b[1] - a[1]);
        
        const firstPlaceScore = sortedScores[0]?.[1];
        const firstPlaceDraws = sortedScores.filter(([_, score]) => score === firstPlaceScore);
        const hasFirstPlaceDraw = firstPlaceDraws.length > 1;

        let placement = 0;
        for (let i = 0; i < sortedScores.length; i++) {
            if (sortedScores[i][0] === currentPlayer) {
                placement = i + 1;
                break;
            }
        }

        if (placement === 1 && !hasFirstPlaceDraw) wins++;

        // Process boulders and update ELO for ALL players
        for (const boulder of video.boulders || []) {
            const performances = boulder.performances || {};
            const participants = Object.keys(performances);
            const boulderScores = calculateBoulderPoints(performances);
            
            // Track current player stats
            if (currentPlayer in performances) {
                participatedInVideo = true;
                boulders++;
                
                const result = performances[currentPlayer];
                if (result === "Flash") {
                    flashes++;
                    cumulativeFlash++;
                } else if (result === "Top") {
                    tops++;
                    cumulativeTop++;
                } else {
                    fails++;
                    cumulativeFail++;
                }
            }

            // Update ELO for all pairwise comparisons
            for (let j = 0; j < participants.length; j++) {
                const p1 = participants[j];
                const s1 = boulderScores[p1];

                for (let k = j + 1; k < participants.length; k++) {
                    const p2 = participants[k];
                    const s2 = boulderScores[p2];

                    const p1InFirstDraw = hasFirstPlaceDraw && firstPlaceDraws.some(([name]) => name === p1);
                    const p2InFirstDraw = hasFirstPlaceDraw && firstPlaceDraws.some(([name]) => name === p2);

                    if (p1InFirstDraw && p2InFirstDraw) {
                        const eloDiff = Math.abs(elo[p1] - elo[p2]);
                        const adjustedK = K * Math.min(0.3, eloDiff / 400);
                        const E1 = 1 / (1 + Math.pow(10, (elo[p2] - elo[p1]) / 400));
                        const E2 = 1 / (1 + Math.pow(10, (elo[p1] - elo[p2]) / 400));
                        elo[p1] += adjustedK * (0.5 - E1);
                        elo[p2] += adjustedK * (0.5 - E2);
                        continue;
                    } else if (s1 === s2) {
                        continue;
                    }

                    const S = s1 > s2 ? 1 : 0;
                    const E = 1 / (1 + Math.pow(10, (elo[p2] - elo[p1]) / 400));
                    const delta = K * (S - E);
                    elo[p1] += delta;
                    elo[p2] -= delta;
                }
            }
        }

        // Store history for current player
        if (participatedInVideo) {
            playerEloHistory.push({ date: videoDate, elo: elo[currentPlayer] });
            playerPerformance.push({
                date: videoDate,
                flashes: cumulativeFlash,
                tops: cumulativeTop,
                fails: cumulativeFail
            });
        }
    }

    const currentElo = elo[currentPlayer] || INITIAL_ELO;
    const successRate = boulders > 0 ? (((flashes + tops) / boulders) * 100).toFixed(1) : 0;

    document.getElementById('current-elo').textContent = Math.round(currentElo);
    document.getElementById('total-wins').textContent = wins;
    document.getElementById('success-rate').textContent = successRate + '%';

    const statsData = [
        { value: boulders, label: 'Total Boulders' },
        { value: flashes, label: 'Flashes' },
        { value: tops, label: 'Tops' },
        { value: fails, label: 'Fails' },
        { value: (flashes + tops), label: 'Sends' },
        { value: videosData.filter(v => v.boulders?.some(b => currentPlayer in (b.performances || {}))).length, label: 'Sessions' }
    ];

    document.getElementById('stats-row').innerHTML = statsData.map(s => `
        <div class="stat-box">
            <div class="stat-box-value">${s.value}</div>
            <div class="stat-box-label">${s.label}</div>
        </div>
    `).join('');
}

function setupDateFilters() {
    if (playerPerformance.length === 0) return;

    const startDate = playerPerformance[0].date;
    const endDate = playerPerformance[playerPerformance.length - 1].date;

    document.getElementById('filter-start').value = startDate;
    document.getElementById('filter-end').value = endDate;
    document.getElementById('filter-start').max = endDate;
    document.getElementById('filter-end').max = endDate;
    document.getElementById('filter-start').min = startDate;
    document.getElementById('filter-end').min = startDate;

    document.getElementById('filter-start').addEventListener('change', updateAllCharts);
    document.getElementById('filter-end').addEventListener('change', updateAllCharts);
}

function updateAllCharts() {
    const startDate = document.getElementById('filter-start')?.value;
    const endDate = document.getElementById('filter-end')?.value;
    
    updateEloChart(startDate, endDate);
    updatePerformanceChart(startDate, endDate);
    updateBoulderChart();
}

function updateEloChart(startDate, endDate) {
    const filtered = playerEloHistory.filter(p => 
        (!startDate || !endDate || (p.date >= startDate && p.date <= endDate))
    );

    if (filtered.length === 0) return;

    const trace = {
        x: filtered.map(p => p.date),
        y: filtered.map(p => p.elo),
        type: 'scatter',
        mode: 'lines+markers',
        line: { 
            color: PLAYER_COLORS[currentPlayer] || '#00e5ff',
            width: 3,
            shape: 'spline'
        },
        marker: { size: 6, color: PLAYER_COLORS[currentPlayer] || '#00e5ff' },
        fill: 'tozeroy',
        fillcolor: 'rgba(0, 229, 255, 0.1)',
        name: 'ELO Rating'
    };

    const layout = {
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        font: { color: '#e3f2fd', family: 'IBM Plex Mono', size: 11 },
        xaxis: {
            gridcolor: 'rgba(144, 202, 249, 0.1)',
            type: 'date',
            fixedrange: true
        },
        yaxis: {
            gridcolor: 'rgba(144, 202, 249, 0.1)',
            title: 'ELO Rating',
            range: [1000, 2000],
            fixedrange: true
        },
        hovermode: 'x unified',
        margin: { t: 20, r: 20, b: 40, l: 60 },
        dragmode: false
    };

    const config = { 
        responsive: true, 
        displayModeBar: false,
        staticPlot: isMobile
    };

    Plotly.newPlot('elo-chart', [trace], layout, config);
}

function updatePerformanceChart(startDate, endDate) {
    const filtered = playerPerformance.filter(p => 
        (!startDate || !endDate || (p.date >= startDate && p.date <= endDate))
    );

    if (filtered.length === 0) return;

    const traces = [
        {
            x: filtered.map(p => p.date),
            y: filtered.map(p => p.flashes),
            name: 'Flashes',
            type: 'scatter',
            mode: 'lines+markers',
            line: { color: '#FFD700', width: 3, shape: 'spline' },
            marker: { size: 6 }
        },
        {
            x: filtered.map(p => p.date),
            y: filtered.map(p => p.tops),
            name: 'Tops',
            type: 'scatter',
            mode: 'lines+markers',
            line: { color: '#4ade80', width: 3, shape: 'spline' },
            marker: { size: 6 }
        },
        {
            x: filtered.map(p => p.date),
            y: filtered.map(p => p.fails),
            name: 'Fails',
            type: 'scatter',
            mode: 'lines+markers',
            line: { color: '#dc2626', width: 3, shape: 'spline' },
            marker: { size: 6 }
        }
    ];

    const layout = {
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        font: { color: '#e3f2fd', family: 'IBM Plex Mono', size: 11 },
        xaxis: {
            gridcolor: 'rgba(144, 202, 249, 0.1)',
            type: 'date',
            fixedrange: true
        },
        yaxis: {
            gridcolor: 'rgba(144, 202, 249, 0.1)',
            title: 'Cumulative Count',
            fixedrange: true
        },
        legend: {
            x: 0.01, y: 0.99,
            bgcolor: 'rgba(10, 25, 41, 0.8)'
        },
        hovermode: 'x unified',
        margin: { t: 20, r: 20, b: 40, l: 60 },
        dragmode: false
    };

    const config = { 
        responsive: true, 
        displayModeBar: false,
        staticPlot: isMobile
    };

    Plotly.newPlot('performance-chart', traces, layout, config);
}

function updateBoulderChart() {
    let flashes = 0, tops = 0, fails = 0;
    
    for (const video of videosData) {
        for (const boulder of video.boulders || []) {
            const result = boulder.performances?.[currentPlayer];
            if (result === "Flash") flashes++;
            else if (result === "Top") tops++;
            else if (result === "Fail") fails++;
        }
    }

    const trace = {
        values: [flashes, tops, fails],
        labels: ['Flash', 'Top', 'Fail'],
        type: 'pie',
        marker: {
            colors: ['#FFD700', '#4ade80', '#dc2626']
        },
        textfont: {
            family: 'Bebas Neue',
            size: 16,
            color: '#0a1929'
        },
        hoverinfo: 'label+percent+value'
    };

    const layout = {
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        font: { color: '#e3f2fd', family: 'IBM Plex Mono' },
        showlegend: true,
        legend: {
            x: 0.01, y: 0.99,
            bgcolor: 'rgba(10, 25, 41, 0.8)'
        },
        margin: { t: 20, r: 20, b: 20, l: 20 }
    };

    const config = { 
        responsive: true, 
        displayModeBar: false,
        staticPlot: isMobile
    };

    Plotly.newPlot('boulder-chart', [trace], layout, config);
}

function setupOpponentSelector() {
    const allPlayers = new Set();
    
    for (const video of videosData) {
        for (const boulder of video.boulders || []) {
            for (const player in boulder.performances || {}) {
                if (player !== currentPlayer) {
                    allPlayers.add(player);
                }
            }
        }
    }

    const select = document.getElementById('opponent-select');
    select.innerHTML = '<option value="">Choose a player...</option>' +
        Array.from(allPlayers).sort().map(p => 
            `<option value="${p}">${p}</option>`
        ).join('');

    select.addEventListener('change', (e) => {
        if (e.target.value) {
            calculateH2H(e.target.value);
        }
    });
}

function calculateH2H(opponent) {
    const INITIAL_ELO = 1500;
    const K = 16;
    
    const elo = { [currentPlayer]: INITIAL_ELO, [opponent]: INITIAL_ELO };
    const stats = {
        [currentPlayer]: { flashes: 0, tops: 0, fails: 0, boulders: 0 },
        [opponent]: { flashes: 0, tops: 0, fails: 0, boulders: 0 }
    };

    let duelsFound = 0;

    for (const video of videosData) {
        for (const boulder of video.boulders || []) {
            const performances = boulder.performances || {};
            
            if (!(currentPlayer in performances) || !(opponent in performances)) {
                continue;
            }

            duelsFound++;

            for (const player of [currentPlayer, opponent]) {
                const result = performances[player];
                stats[player].boulders++;
                if (result === "Flash") stats[player].flashes++;
                else if (result === "Top") stats[player].tops++;
                else stats[player].fails++;
            }

            const r1 = performances[currentPlayer];
            const r2 = performances[opponent];
            const s1 = r1 === "Flash" ? 2 : (r1 === "Top" ? 1 : 0);
            const s2 = r2 === "Flash" ? 2 : (r2 === "Top" ? 1 : 0);

            if (s1 !== s2) {
                const S = s1 > s2 ? 1 : 0;
                const E = 1 / (1 + Math.pow(10, (elo[opponent] - elo[currentPlayer]) / 400));
                const delta = K * (S - E);
                
                elo[currentPlayer] += delta;
                elo[opponent] -= delta;
            }
        }
    }

    displayH2H(opponent, stats, elo, duelsFound);
}

function displayH2H(opponent, stats, elo, duelsFound) {
    const container = document.getElementById('h2h-content');
    
    if (duelsFound === 0) {
        container.innerHTML = '<div class="loading">No head-to-head data found</div>';
        return;
    }

    const s1 = stats[currentPlayer];
    const s2 = stats[opponent];
    const successRate1 = s1.boulders > 0 ? (((s1.flashes + s1.tops) / s1.boulders) * 100).toFixed(1) : 0;
    const successRate2 = s2.boulders > 0 ? (((s2.flashes + s2.tops) / s2.boulders) * 100).toFixed(1) : 0;

    container.innerHTML = `
        <table class="h2h-table">
            <thead>
                <tr>
                    <th>Metric</th>
                    <th>${currentPlayer}</th>
                    <th>${opponent}</th>
                </tr>
            </thead>
            <tbody>
                <tr>
                    <td>Boulders</td>
                    <td>${s1.boulders}</td>
                    <td>${s2.boulders}</td>
                </tr>
                <tr>
                    <td>Flash</td>
                    <td>${s1.flashes}</td>
                    <td>${s2.flashes}</td>
                </tr>
                <tr>
                    <td>Top</td>
                    <td>${s1.tops}</td>
                    <td>${s2.tops}</td>
                </tr>
                <tr>
                    <td>Fail</td>
                    <td>${s1.fails}</td>
                    <td>${s2.fails}</td>
                </tr>
                <tr>
                    <td>Success%</td>
                    <td>${successRate1}%</td>
                    <td>${successRate2}%</td>
                </tr>
                <tr>
                    <td>ELO Change</td>
                    <td style="color: ${elo[currentPlayer] >= 1500 ? '#4ade80' : '#dc2626'}">${(elo[currentPlayer] - 1500).toFixed(0)}</td>
                    <td style="color: ${elo[opponent] >= 1500 ? '#4ade80' : '#dc2626'}">${(elo[opponent] - 1500).toFixed(0)}</td>
                </tr>
            </tbody>
        </table>
    `;
}

function renderMatchHistory() {
    const sortedVideos = [...videosData].sort((a, b) => 
        new Date(b.published_at) - new Date(a.published_at)
    );

    const matches = [];

    for (const video of sortedVideos) {
        const videoScores = calculateVideoScores(video);
        const sortedScores = Object.entries(videoScores).sort((a, b) => b[1] - a[1]);
        
        let placement = 0;
        let playerFlash = 0, playerTop = 0, playerFail = 0;

        for (let i = 0; i < sortedScores.length; i++) {
            if (sortedScores[i][0] === currentPlayer) {
                placement = i + 1;
                break;
            }
        }

        if (placement === 0) continue;

        for (const boulder of video.boulders || []) {
            const result = boulder.performances?.[currentPlayer];
            if (result === "Flash") playerFlash++;
            else if (result === "Top") playerTop++;
            else if (result === "Fail") playerFail++;
        }

        const placementClass = placement === 1 ? 'placement-1st' : 
                               placement === 2 ? 'placement-2nd' : 
                               placement === 3 ? 'placement-3rd' : 'placement-other';

        const date = new Date(video.published_at).toLocaleDateString();
        const thumbnailUrl = `thumbnails/${video.video_id}.jpg`;
        const youtubeUrl = `https://www.youtube.com/watch?v=${video.video_id}`;

        matches.push(`
            <div class="match-card">
                <a href="${youtubeUrl}" target="_blank">
                    <img src="${thumbnailUrl}" class="match-thumb" 
                         onerror="this.style.opacity='0.3'" alt="Thumbnail">
                </a>
                <div class="match-placement ${placementClass}">${placement}</div>
                <div class="match-info">
                    <div class="match-title">${video.title}</div>
                    <div class="match-date">${date}</div>
                </div>
                <div class="match-stats">
                    <div class="match-stat">
                        <div class="match-stat-value stat-flash">${playerFlash}</div>
                        <div class="match-stat-label">Flash</div>
                    </div>
                    <div class="match-stat">
                        <div class="match-stat-value stat-top">${playerTop}</div>
                        <div class="match-stat-label">Top</div>
                    </div>
                    <div class="match-stat">
                        <div class="match-stat-value stat-fail">${playerFail}</div>
                        <div class="match-stat-label">Fail</div>
                    </div>
                </div>
            </div>
        `);
    }

    document.getElementById('match-history').innerHTML = matches.join('');
}

window.addEventListener('DOMContentLoaded', initProfile);
