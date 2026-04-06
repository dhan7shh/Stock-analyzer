const API_BASE_URL = 'http://localhost:8001';

let singlePieChart = null;
let compareChart1 = null;
let compareChart2 = null;

function switchTab(tab) {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.search-container').forEach(c => c.classList.remove('active'));
    
    // Hide results
    document.getElementById('single-results').classList.add('hidden');
    document.getElementById('compare-results').classList.add('hidden');
    hideError();

    if (tab === 'single') {
        document.querySelector('.tab-btn:nth-child(1)').classList.add('active');
        document.getElementById('single-search').classList.add('active');
    } else {
        document.querySelector('.tab-btn:nth-child(2)').classList.add('active');
        document.getElementById('compare-search').classList.add('active');
    }
}

function showLoader() {
    document.getElementById('loader').classList.remove('hidden');
    document.getElementById('single-results').classList.add('hidden');
    document.getElementById('compare-results').classList.add('hidden');
    hideError();
}

function hideLoader() {
    document.getElementById('loader').classList.add('hidden');
}

function showError(msg) {
    const errEl = document.getElementById('error-message');
    errEl.innerText = msg;
    errEl.classList.remove('hidden');
}

function hideError() {
    document.getElementById('error-message').classList.add('hidden');
}

function getColorClass(value) {
    if (value > 0) return 'text-positive';
    if (value < 0) return 'text-negative';
    return 'text-neutral';
}

function getRecClass(rec) {
    if (rec === 'Buy') return 'text-positive';
    if (rec === 'Sell') return 'text-negative';
    return 'text-neutral';
}

// Chart.js common options
Chart.defaults.color = '#94a3b8';
Chart.defaults.font.family = 'Inter';

function createPieChart(ctxId, data, existingChart) {
    const ctx = document.getElementById(ctxId);
    if (!ctx) return existingChart;
    
    if (existingChart) {
        existingChart.destroy();
    }
    
    return new Chart(ctx, {
        type: 'doughnut',
        data: {
            labels: ['Positive', 'Negative', 'Neutral'],
            datasets: [{
                data: [data.positive, data.negative, data.neutral],
                backgroundColor: ['#10b981', '#ef4444', '#64748b'],
                borderWidth: 0,
                hoverOffset: 4
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { position: 'bottom' }
            },
            cutout: '70%'
        }
    });
}

function renderNews(headlines) {
    const list = document.getElementById('headlines-list');
    list.innerHTML = '';
    
    if (!headlines || headlines.length === 0) {
        list.innerHTML = '<li class="news-item">No news found.</li>';
        return;
    }

    headlines.forEach(news => {
        const li = document.createElement('li');
        li.className = 'news-item';
        
        li.innerHTML = `
            <a href="${news.url}" target="_blank" class="news-title">${news.title}</a>
            <span class="sentiment-badge badge-${news.sentiment_label}">${news.sentiment_label}</span>
        `;
        list.appendChild(li);
    });
}

async function analyzeStock() {
    const input = document.getElementById('stock-input').value.trim();
    if (!input) return showError("Please enter a stock name.");

    showLoader();
    try {
        const res = await fetch(`${API_BASE_URL}/analyze-stock?stock=${encodeURIComponent(input)}`);
        if (!res.ok) throw new Error("Failed to fetch data.");
        const data = await res.json();
        
        // Populate DOM
        const scoreEl = document.getElementById('sentiment-score');
        scoreEl.innerText = data.score;
        scoreEl.className = `score-value ${getColorClass(data.score)}`;
        
        const recEl = document.getElementById('recommendation');
        recEl.innerText = data.recommendation;
        recEl.className = `rec-value ${getRecClass(data.recommendation)}`;

        document.getElementById('confidence').innerText = `${data.confidence}%`;
        document.getElementById('explanation-text').innerText = data.explanation;

        // Render Chart
        singlePieChart = createPieChart('pieChart', data.sentiment_data, singlePieChart);
        
        // Render News
        renderNews(data.headlines);

        // Show Results
        hideLoader();
        document.getElementById('single-results').classList.remove('hidden');

    } catch (e) {
        hideLoader();
        showError("An error occurred while analyzing the stock. Ensure the backend is running.");
        console.error(e);
    }
}

async function compareStocks() {
    const stock1 = document.getElementById('stock1-input').value.trim();
    const stock2 = document.getElementById('stock2-input').value.trim();
    
    if (!stock1 || !stock2) return showError("Please enter both stock names.");

    showLoader();
    try {
        const res = await fetch(`${API_BASE_URL}/compare-stocks?stock1=${encodeURIComponent(stock1)}&stock2=${encodeURIComponent(stock2)}`);
        if (!res.ok) throw new Error("Failed to fetch data.");
        const data = await res.json();
        
        const populateCol = (colId, stockData, chartVar) => {
            document.getElementById(`c${colId}-title`).innerText = stockData.stock;
            const scoreEl = document.getElementById(`c${colId}-score`);
            scoreEl.innerText = stockData.score;
            scoreEl.className = getColorClass(stockData.score);
            
            const recEl = document.getElementById(`c${colId}-rec`);
            recEl.innerText = stockData.recommendation;
            recEl.className = getRecClass(stockData.recommendation);

            document.getElementById(`c${colId}-exp`).innerText = stockData.explanation;
            
            return createPieChart(`c${colId}-pieChart`, stockData.sentiment_data, chartVar);
        };

        compareChart1 = populateCol('1', data.stock1, compareChart1);
        compareChart2 = populateCol('2', data.stock2, compareChart2);

        hideLoader();
        document.getElementById('compare-results').classList.remove('hidden');

    } catch (e) {
        hideLoader();
        showError("An error occurred while comparing the stocks. Ensure the backend is running.");
        console.error(e);
    }
}

let autocompleteTimeout = null;

function setupAutocomplete(inputId, listId) {
    const inputEl = document.getElementById(inputId);
    const listEl = document.getElementById(listId);

    // Close list when clicking outside
    document.addEventListener('click', (e) => {
        if (!inputEl.contains(e.target) && !listEl.contains(e.target)) {
            listEl.classList.add('hidden');
        }
    });

    inputEl.addEventListener('input', (e) => {
        clearTimeout(autocompleteTimeout);
        const query = e.target.value.trim();
        
        if (query.length < 1) {
            listEl.innerHTML = '';
            listEl.classList.add('hidden');
            return;
        }

        autocompleteTimeout = setTimeout(async () => {
            try {
                const res = await fetch(`${API_BASE_URL}/search-stocks?query=${encodeURIComponent(query)}`);
                if (!res.ok) throw new Error();
                const stocks = await res.json();
                
                if (stocks.length === 0) {
                    listEl.classList.add('hidden');
                    return;
                }

                listEl.innerHTML = stocks.map(stock => `
                    <div class="autocomplete-item" data-symbol="${stock.symbol}">
                        <div class="ac-symbol">${stock.symbol}</div>
                        <div class="ac-name">${stock.name} ${stock.exchange ? `(${stock.exchange})` : ''}</div>
                    </div>
                `).join('');
                listEl.classList.remove('hidden');

                // Attach click listeners
                listEl.querySelectorAll('.autocomplete-item').forEach(item => {
                    item.addEventListener('click', () => {
                        inputEl.value = item.getAttribute('data-symbol');
                        listEl.classList.add('hidden');
                    });
                });
            } catch (err) {
                console.error("Autocomplete error:", err);
            }
        }, 300);
    });
}

setupAutocomplete('stock-input', 'single-autocomplete');
setupAutocomplete('stock1-input', 'compare1-autocomplete');
setupAutocomplete('stock2-input', 'compare2-autocomplete');

// Add event listener for enter key
document.getElementById('stock-input').addEventListener('keypress', function (e) {
    if (e.key === 'Enter') analyzeStock();
});
document.getElementById('stock2-input').addEventListener('keypress', function (e) {
    if (e.key === 'Enter') compareStocks();
});
