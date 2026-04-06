from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import List, Dict
from vaderSentiment.vaderSentiment import SentimentIntensityAnalyzer


app = FastAPI(title="AI Stock Sentiment Analyzer API")

# Add CORS Middleware to allow requests from the frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

analyzer = SentimentIntensityAnalyzer()

class Headline(BaseModel):
    title: str
    url: str
    sentiment_score: float
    sentiment_label: str

class SentimentData(BaseModel):
    positive: float
    negative: float
    neutral: float

class AnalysisResponse(BaseModel):
    stock: str
    score: float
    sentiment_data: SentimentData
    recommendation: str
    confidence: float
    explanation: str
    headlines: List[Headline]
    
class CompareResponse(BaseModel):
    stock1: AnalysisResponse
    stock2: AnalysisResponse

def fetch_stock_news(stock_name: str, max_results: int = 15) -> List[Dict[str, str]]:
    results = []
    
    # Try fetching via yfinance first as it is more resilient to rate limits
    import yfinance as yf
    try:
        ticker = yf.Ticker(stock_name)
        yf_news = ticker.news
        if yf_news:
            for article in yf_news:
                if not isinstance(article, dict): continue
                content = article.get("content") or article
                
                title = content.get("title") or ""
                click_through = content.get("clickThroughUrl") or {}
                url = click_through.get("url") or content.get("link") or content.get("url") or ""
                
                title_str = str(title).strip()
                url_str = str(url).strip()
                
                if title_str and title_str.lower() != "none" and len(title_str) > 2:
                    results.append({"title": title_str, "url": url_str})
                    if len(results) >= max_results: break
                    
            if len(results) > 0:
                return results
    except Exception as e:
        print(f"Error fetching yfinance news for {stock_name}: {e}")

    # Fallback to Google News RSS (works better with company names)
    import urllib.request
    import urllib.parse
    import xml.etree.ElementTree as ET
    try:
        query = urllib.parse.quote(f"{stock_name} stock news")
        url = f"https://news.google.com/rss/search?q={query}&hl=en-US&gl=US&ceid=US:en"
        
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'})
        with urllib.request.urlopen(req) as response:
            xml_data = response.read()
            
        root = ET.fromstring(xml_data)
        for item in root.findall('.//item'):
            title_elem = item.find('title')
            link_elem = item.find('link')
            
            if title_elem is not None and link_elem is not None:
                title_str = str(title_elem.text or "").strip()
                url_str = str(link_elem.text or "").strip()
                
                if title_str and title_str.lower() != "none" and len(title_str) > 2:
                    results.append({"title": title_str, "url": url_str})
                    if len(results) >= max_results: break
    except Exception as e:
        print(f"Error fetching Google news for {stock_name}: {e}")
        
    return results

def get_recommendation(compound_score: float) -> tuple[str, str]:
    if compound_score >= 0.5:
        return "Buy", "Strong positive sentiment indicates a favorable market outlook."
    elif compound_score >= 0.1:
        return "Hold", "Slightly positive to neutral sentiment. Better to wait for stronger signals."
    elif compound_score > -0.1:
        return "Hold", "Neutral sentiment. No strong market direction identified."
    elif compound_score > -0.5:
        return "Sell", "Negative sentiment emerging. Consider reducing exposure."
    else:
        return "Sell", "Strong negative sentiment indicates potential widespread concern."

def analyze_stock_logic(stock_name: str) -> AnalysisResponse:
    news_items = fetch_stock_news(stock_name, max_results=20)
    
    if not news_items:
        # Provide fallback if duckduckgo search fails or finds no news
        return AnalysisResponse(
            stock=stock_name,
            score=0.0,
            sentiment_data=SentimentData(positive=0, negative=0, neutral=100),
            recommendation="Hold",
            confidence=0.0,
            explanation="Could not fetch sufficient news data. Unable to provide a strong recommendation.",
            headlines=[]
        )

    analyzed_headlines = []
    total_compound = 0
    pos_count, neg_count, neu_count = 0, 0, 0
    total_pos_score, total_neg_score, total_neu_score = 0, 0, 0

    for item in news_items:
        title = item["title"]
        vs = analyzer.polarity_scores(title)
        comp = vs['compound']
        
        total_compound += comp
        total_pos_score += vs['pos']
        total_neg_score += vs['neg']
        total_neu_score += vs['neu']
        
        label = "Neutral"
        if comp >= 0.05:
            label = "Positive"
            pos_count += 1
        elif comp <= -0.05:
            label = "Negative"
            neg_count += 1
        else:
            neu_count += 1

        analyzed_headlines.append(Headline(
            title=title,
            url=item["url"],
            sentiment_score=comp,
            sentiment_label=label
        ))

    num_articles = len(news_items)
    avg_compound = total_compound / num_articles
    
    # Calculate percentages
    total_scores_sum = total_pos_score + total_neg_score + total_neu_score
    if total_scores_sum > 0:
        pct_pos = (total_pos_score / total_scores_sum) * 100
        pct_neg = (total_neg_score / total_scores_sum) * 100
        pct_neu = (total_neu_score / total_scores_sum) * 100
    else:
        pct_pos, pct_neg, pct_neu = 0.0, 0.0, 100.0

    # Calculate confidence based on unanimity and number of articles
    # If all articles agree, confidence is higher.
    max_count = max(pos_count, neg_count, neu_count)
    consistency = max_count / num_articles
    volume_factor = min(num_articles / 10, 1.0) # Up to 10 articles maxes out volume factor
    confidence = (consistency * 0.7 + volume_factor * 0.3) * 100
    
    recommendation, explanation = get_recommendation(avg_compound)

    return AnalysisResponse(
        stock=stock_name,
        score=round(avg_compound, 2),
        sentiment_data=SentimentData(
            positive=round(pct_pos, 2),
            negative=round(pct_neg, 2),
            neutral=round(pct_neu, 2)
        ),
        recommendation=recommendation,
        confidence=round(confidence, 1),
        explanation=explanation,
        headlines=analyzed_headlines
    )


@app.get("/analyze-stock", response_model=AnalysisResponse)
async def analyze_stock(stock: str):
    if not stock:
        raise HTTPException(status_code=400, detail="Stock name must be provided")
    
    return analyze_stock_logic(stock)

@app.get("/compare-stocks", response_model=CompareResponse)
async def compare_stocks(stock1: str, stock2: str):
    if not stock1 or not stock2:
        raise HTTPException(status_code=400, detail="Both stock names must be provided")
    
    res1 = analyze_stock_logic(stock1)
    res2 = analyze_stock_logic(stock2)
    
    return CompareResponse(stock1=res1, stock2=res2)

@app.get("/search-stocks")
async def search_stocks(query: str):
    if not query:
        return []
        
    import urllib.request
    import urllib.parse
    import json
    
    try:
        url = f"https://query2.finance.yahoo.com/v1/finance/search?q={urllib.parse.quote(query)}"
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(req) as response:
            data = json.loads(response.read().decode('utf-8'))
            
        quotes = data.get('quotes', [])
        results = []
        for q in quotes:
            if 'symbol' in q and 'shortname' in q:
                results.append({
                    "symbol": q['symbol'],
                    "name": q['shortname'],
                    "exchange": q.get('exchange', '')
                })
        return results[:8]
    except Exception as e:
        print(f"Error searching stocks for {query}: {e}")
        return []

@app.get("/")
def read_root():
    return {"message": "Welcome to the AI Stock Sentiment Analyzer API"}


