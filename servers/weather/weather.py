from typing import Any, List
import httpx
from mcp.server.fastmcp import FastMCP

# Initialize FastMCP server
mcp = FastMCP("weather")

# Constants
NWS_API_BASE = "https://api.weather.gov"
USER_AGENT = "weather-app/1.0"

async def make_nws_request(url: str) -> dict[str, Any] | None:
    """Make a request to the NWS API with proper error handling."""
    headers = {
        "User-Agent": USER_AGENT,
        "Accept": "application/geo+json"
    }
    async with httpx.AsyncClient() as client:
        try:
            response = await client.get(url, headers=headers, timeout=30.0)
            response.raise_for_status()
            return response.json()
        except Exception:
            return None

def format_alert(feature: dict) -> str:
    """Format an alert feature into a readable string."""
    props = feature["properties"]
    return f"""
Event: {props.get('event', 'Unknown')}
Area: {props.get('areaDesc', 'Unknown')}
Severity: {props.get('severity', 'Unknown')}
Description: {props.get('description', 'No description available')}
Instructions: {props.get('instruction', 'No specific instructions provided')}
"""

@mcp.tool()
async def get_alerts(state: str) -> str:
    """Get weather alerts for a US state.

    Args:
        state: Two-letter US state code (e.g. CA, NY)
    """
    url = f"{NWS_API_BASE}/alerts/active/area/{state}"
    data = await make_nws_request(url)

    if not data or "features" not in data:
        return "Unable to fetch alerts or no alerts found."

    if not data["features"]:
        return "No active alerts for this state."

    alerts = [format_alert(feature) for feature in data["features"]]
    return "\n---\n".join(alerts)

@mcp.tool()
async def get_multi_alerts(states: List[str]) -> str:
    """Get weather alerts for multiple US states.

    Args:
        states: Array of two-letter US state codes (e.g. ["CA", "NY", "TX"])
    """
    if not states:
        return "No states provided."
    
    all_alerts = []
    
    for state in states:
        url = f"{NWS_API_BASE}/alerts/active/area/{state.upper()}"
        data = await make_nws_request(url)
        
        if not data or "features" not in data:
            all_alerts.append(f"🚫 {state.upper()}: Unable to fetch alerts")
            continue
            
        if not data["features"]:
            all_alerts.append(f"✅ {state.upper()}: No active alerts")
            continue
            
        state_alerts = [format_alert(feature) for feature in data["features"]]
        alert_summary = f"🚨 {state.upper()} ({len(data['features'])} alerts):\n" + "\n---\n".join(state_alerts)
        all_alerts.append(alert_summary)
    
    return "\n\n" + "="*50 + "\n\n".join(all_alerts)

@mcp.tool()
async def get_forecast(latitude: float, longitude: float) -> str:
    """Get weather forecast for a location.

    Args:
        latitude: Latitude of the location
        longitude: Longitude of the location
    """
    # First get the forecast grid endpoint
    points_url = f"{NWS_API_BASE}/points/{latitude},{longitude}"
    points_data = await make_nws_request(points_url)

    if not points_data:
        return "Unable to fetch forecast data for this location."

    # Get the forecast URL from the points response
    forecast_url = points_data["properties"]["forecast"]
    forecast_data = await make_nws_request(forecast_url)

    if not forecast_data:
        return "Unable to fetch detailed forecast."

    # Format the periods into a readable forecast
    periods = forecast_data["properties"]["periods"]
    forecasts = []
    for period in periods[:5]:  # Only show next 5 periods
        forecast = f"""
{period['name']}:
Temperature: {period['temperature']}°{period['temperatureUnit']}
Wind: {period['windSpeed']} {period['windDirection']}
Forecast: {period['detailedForecast']}
"""
        forecasts.append(forecast)

    return "\n---\n".join(forecasts)

@mcp.tool()
async def get_multi_forecasts(locations: List[dict]) -> str:
    """Get weather forecasts for multiple locations.

    Args:
        locations: Array of location objects with 'name', 'latitude', and 'longitude' keys
                  Example: [{"name": "NYC", "latitude": 40.7128, "longitude": -74.0060}]
    """
    if not locations:
        return "No locations provided."
    
    all_forecasts = []
    
    for location in locations:
        name = location.get('name', 'Unknown Location')
        lat = location.get('latitude')
        lon = location.get('longitude')
        
        if lat is None or lon is None:
            all_forecasts.append(f"❌ {name}: Missing coordinates")
            continue
        
        # First get the forecast grid endpoint
        points_url = f"{NWS_API_BASE}/points/{lat},{lon}"
        points_data = await make_nws_request(points_url)

        if not points_data:
            all_forecasts.append(f"❌ {name}: Unable to fetch forecast data")
            continue

        # Get the forecast URL from the points response
        forecast_url = points_data["properties"]["forecast"]
        forecast_data = await make_nws_request(forecast_url)

        if not forecast_data:
            all_forecasts.append(f"❌ {name}: Unable to fetch detailed forecast")
            continue

        # Format the periods into a readable forecast (first 3 periods)
        periods = forecast_data["properties"]["periods"]
        forecasts = []
        for period in periods[:3]:  # Show next 3 periods for each location
            forecast = f"""  {period['name']}:
  Temperature: {period['temperature']}°{period['temperatureUnit']}
  Wind: {period['windSpeed']} {period['windDirection']}
  Forecast: {period['detailedForecast']}"""
            forecasts.append(forecast)

        location_forecast = f"📍 {name} ({lat}, {lon}):\n" + "\n---\n".join(forecasts)
        all_forecasts.append(location_forecast)
    
    return "\n\n" + "="*60 + "\n\n".join(all_forecasts)

@mcp.tool()
async def compare_weather_conditions(conditions: List[dict]) -> str:
    """Compare weather conditions across multiple data points.

    Args:
        conditions: Array of weather condition objects with 'location', 'temperature', 'condition' keys
                   Example: [{"location": "NYC", "temperature": 72, "condition": "sunny", "humidity": 65}]
    """
    if not conditions:
        return "No weather conditions provided."
    
    if len(conditions) < 2:
        return "Need at least 2 locations to compare weather conditions."
    
    # Extract temperatures and find extremes
    temps = [(cond.get('temperature', 0), cond.get('location', 'Unknown')) for cond in conditions]
    hottest_temp, hottest_location = max(temps, key=lambda x: x[0])
    coldest_temp, coldest_location = min(temps, key=lambda x: x[0])
    avg_temp = sum(temp for temp, _ in temps) / len(temps)
    
    # Group by conditions if available
    condition_groups = {}
    for cond in conditions:
        weather_condition = cond.get('condition', 'unknown').lower()
        if weather_condition not in condition_groups:
            condition_groups[weather_condition] = []
        condition_groups[weather_condition].append(cond.get('location', 'Unknown'))
    
    # Build comparison report
    comparison = f"""🌡️ WEATHER COMPARISON REPORT
Locations analyzed: {len(conditions)}

TEMPERATURE ANALYSIS:
🔥 Hottest: {hottest_location} at {hottest_temp}°F
🧊 Coldest: {coldest_location} at {coldest_temp}°F  
📊 Average: {avg_temp:.1f}°F
📈 Temperature Range: {hottest_temp - coldest_temp}°F

CONDITIONS BREAKDOWN:"""
    
    for condition, locations in condition_groups.items():
        comparison += f"\n{condition.title()}: {', '.join(locations)} ({len(locations)} locations)"
    
    # Add detailed breakdown
    comparison += f"\n\nDETAILED DATA:"
    for cond in conditions:
        location = cond.get('location', 'Unknown')
        temp = cond.get('temperature', 'N/A')
        weather = cond.get('condition', 'unknown')
        humidity = cond.get('humidity')
        
        detail = f"\n📍 {location}: {temp}°F, {weather}"
        if humidity:
            detail += f", {humidity}% humidity"
        comparison += detail
    
    return comparison

@mcp.prompt("weather-alerts")
def weather_alerts_prompt(state: str) -> dict:
    """Get weather alerts for a specific state."""
    return {
        "description": f"Weather alerts for {state}",
        "messages": [
            {
                "role": "user",
                "content": {
                    "type": "text",
                    "text": f"What are the current weather alerts in {state}?"
                }
            }
        ]
    }

@mcp.prompt("multi-state-alerts")
def multi_state_alerts_prompt(states: List[str]) -> dict:
    """Get weather alerts for multiple states."""
    states_str = ", ".join(states)
    return {
        "description": f"Weather alerts for multiple states: {states_str}",
        "messages": [
            {
                "role": "user",
                "content": {
                    "type": "text",
                    "text": f"What are the current weather alerts in these states: {states_str}?"
                }
            }
        ]
    }

@mcp.prompt("weather-forecast")
def weather_forecast_prompt(latitude: float, longitude: float) -> dict:
    """Get weather forecast for a specific location."""
    return {
        "description": f"Weather forecast for ({latitude}, {longitude})",
        "messages": [
            {
                "role": "user",
                "content": {
                    "type": "text",
                    "text": f"What is the weather forecast for location at latitude {latitude} and longitude {longitude}?"
                }
            }
        ]
    }

if __name__ == "__main__":
    # Initialize and run the server
    mcp.run(transport='stdio')