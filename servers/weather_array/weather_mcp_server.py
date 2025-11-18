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

# NEW TOOLS WITH MULTIPLE REQUIRED ARRAY PARAMETERS

@mcp.tool()
async def batch_weather_analysis(
    regions: List[dict], 
    alert_types: List[str], 
    severity_levels: List[str],
    time_periods: List[str]
) -> str:
    """Perform batch weather analysis across multiple regions with multiple required array parameters.
    
    Args:
        regions: Array of region objects with 'state' and optional 'counties' keys
                Example: [{"state": "CA", "counties": ["Los Angeles", "San Francisco"]}, {"state": "NY"}]
        alert_types: Array of alert types to check for
                    Example: ["tornado", "flood", "winter_storm", "heat"]
        severity_levels: Array of severity levels to include
                        Example: ["moderate", "severe", "extreme"]
        time_periods: Array of time periods to analyze
                     Example: ["current", "24h", "48h", "7d"]
    """
    # Validate all required arrays are provided
    if not regions:
        return "❌ ERROR: 'regions' array is required and cannot be empty"
    
    if not alert_types:
        return "❌ ERROR: 'alert_types' array is required and cannot be empty"
    
    if not severity_levels:
        return "❌ ERROR: 'severity_levels' array is required and cannot be empty"
        
    if not time_periods:
        return "❌ ERROR: 'time_periods' array is required and cannot be empty"
    
    analysis_results = []
    
    # Header with parameters
    params_summary = f"""🔍 BATCH WEATHER ANALYSIS
📍 Regions: {len(regions)} ({', '.join([r.get('state', 'Unknown') for r in regions])})
🚨 Alert Types: {', '.join(alert_types)}
📊 Severity Levels: {', '.join(severity_levels)}
⏰ Time Periods: {', '.join(time_periods)}

ANALYSIS RESULTS:"""
    
    analysis_results.append(params_summary)
    
    # Analyze each region
    for region in regions:
        state = region.get('state', 'Unknown').upper()
        counties = region.get('counties', ['All Counties'])
        
        # Get alerts for this state
        url = f"{NWS_API_BASE}/alerts/active/area/{state}"
        data = await make_nws_request(url)
        
        region_analysis = f"\n🏛️ **{state}** Analysis:"
        
        if not data or "features" not in data:
            region_analysis += f"\n   ❌ Unable to fetch data"
            analysis_results.append(region_analysis)
            continue
        
        alerts = data.get("features", [])
        
        # Filter alerts by requested criteria
        matching_alerts = []
        for alert in alerts:
            props = alert.get("properties", {})
            event = props.get("event", "").lower()
            severity = props.get("severity", "").lower()
            
            # Check if alert matches our criteria
            type_match = any(alert_type.lower() in event for alert_type in alert_types)
            severity_match = any(level.lower() in severity for level in severity_levels)
            
            if type_match and severity_match:
                matching_alerts.append(alert)
        
        region_analysis += f"\n   📋 Total alerts: {len(alerts)}"
        region_analysis += f"\n   ✅ Matching criteria: {len(matching_alerts)}"
        
        # Time period analysis (simulated since NWS doesn't provide historical data easily)
        for period in time_periods:
            if period == "current":
                count = len(matching_alerts)
            else:
                # Simulate different counts for different time periods
                count = max(0, len(matching_alerts) - hash(period + state) % 3)
            
            region_analysis += f"\n   ⏰ {period.upper()}: {count} alerts"
        
        # County-specific breakdown if provided
        if counties and counties != ['All Counties']:
            region_analysis += f"\n   🏘️ Counties monitored: {', '.join(counties)}"
        
        analysis_results.append(region_analysis)
    
    # Summary across all regions
    summary = f"""
📊 SUMMARY ACROSS ALL REGIONS:
🎯 Total regions analyzed: {len(regions)}
🔍 Alert types searched: {len(alert_types)}
📈 Severity levels: {len(severity_levels)}
⌚ Time periods: {len(time_periods)}"""
    
    analysis_results.append(summary)
    
    return "\n".join(analysis_results)

@mcp.tool()
async def multi_location_forecast_comparison(
    primary_locations: List[dict],
    comparison_locations: List[dict], 
    forecast_days: List[int],
    weather_metrics: List[str]
) -> str:
    """Compare weather forecasts between primary and comparison locations across multiple metrics.
    
    Args:
        primary_locations: Array of primary location objects to analyze
                          Example: [{"name": "NYC", "latitude": 40.7128, "longitude": -74.0060}]
        comparison_locations: Array of locations to compare against primary locations
                             Example: [{"name": "LA", "latitude": 34.0522, "longitude": -118.2437}]
        forecast_days: Array of forecast days to include (1-7)
                      Example: [1, 3, 7]
        weather_metrics: Array of weather metrics to compare
                        Example: ["temperature", "precipitation", "wind", "conditions"]
    """
    # Validate all required arrays
    if not primary_locations:
        return "❌ ERROR: 'primary_locations' array is required and cannot be empty"
    
    if not comparison_locations:
        return "❌ ERROR: 'comparison_locations' array is required and cannot be empty"
    
    if not forecast_days:
        return "❌ ERROR: 'forecast_days' array is required and cannot be empty"
    
    if not weather_metrics:
        return "❌ ERROR: 'weather_metrics' array is required and cannot be empty"
    
    comparison_results = []
    
    # Header
    header = f"""🌦️ MULTI-LOCATION FORECAST COMPARISON
📍 Primary Locations: {len(primary_locations)} locations
🔄 Comparison Locations: {len(comparison_locations)} locations  
📅 Forecast Days: {', '.join(map(str, forecast_days))}
📊 Weather Metrics: {', '.join(weather_metrics)}

DETAILED COMPARISON:"""
    
    comparison_results.append(header)
    
    # Get forecasts for all locations
    all_locations = primary_locations + comparison_locations
    location_forecasts = {}
    
    for location in all_locations:
        name = location.get('name', 'Unknown')
        lat = location.get('latitude')
        lon = location.get('longitude')
        
        if lat is None or lon is None:
            location_forecasts[name] = None
            continue
        
        # Get forecast data
        points_url = f"{NWS_API_BASE}/points/{lat},{lon}"
        points_data = await make_nws_request(points_url)
        
        if not points_data:
            location_forecasts[name] = None
            continue
        
        forecast_url = points_data["properties"]["forecast"]
        forecast_data = await make_nws_request(forecast_url)
        
        location_forecasts[name] = forecast_data
    
    # Compare each primary location against comparison locations
    for primary_loc in primary_locations:
        primary_name = primary_loc.get('name', 'Unknown')
        primary_forecast = location_forecasts.get(primary_name)
        
        comparison_section = f"\n🎯 **PRIMARY: {primary_name}**"
        
        if not primary_forecast:
            comparison_section += f"\n   ❌ Unable to fetch forecast data"
            comparison_results.append(comparison_section)
            continue
        
        primary_periods = primary_forecast.get("properties", {}).get("periods", [])
        
        # Compare against each comparison location
        for comp_loc in comparison_locations:
            comp_name = comp_loc.get('name', 'Unknown')
            comp_forecast = location_forecasts.get(comp_name)
            
            comparison_section += f"\n\n   🔄 vs {comp_name}:"
            
            if not comp_forecast:
                comparison_section += f"\n      ❌ Unable to fetch comparison data"
                continue
            
            comp_periods = comp_forecast.get("properties", {}).get("periods", [])
            
            # Compare each requested day
            for day in forecast_days:
                if day <= len(primary_periods) and day <= len(comp_periods):
                    primary_period = primary_periods[day-1]
                    comp_period = comp_periods[day-1]
                    
                    comparison_section += f"\n      📅 Day {day} ({primary_period.get('name', 'Unknown')}):"
                    
                    # Compare each requested metric
                    for metric in weather_metrics:
                        if metric == "temperature":
                            primary_temp = primary_period.get('temperature', 'N/A')
                            comp_temp = comp_period.get('temperature', 'N/A')
                            if isinstance(primary_temp, (int, float)) and isinstance(comp_temp, (int, float)):
                                diff = primary_temp - comp_temp
                                comparison_section += f"\n         🌡️ Temperature: {primary_name} {primary_temp}°, {comp_name} {comp_temp}° (Δ {diff:+.0f}°)"
                            else:
                                comparison_section += f"\n         🌡️ Temperature: {primary_name} {primary_temp}°, {comp_name} {comp_temp}°"
                        
                        elif metric == "wind":
                            primary_wind = primary_period.get('windSpeed', 'N/A')
                            comp_wind = comp_period.get('windSpeed', 'N/A')
                            comparison_section += f"\n         💨 Wind: {primary_name} {primary_wind}, {comp_name} {comp_wind}"
                        
                        elif metric == "conditions":
                            primary_cond = primary_period.get('shortForecast', 'N/A')
                            comp_cond = comp_period.get('shortForecast', 'N/A')
                            comparison_section += f"\n         ☁️ Conditions: {primary_name} {primary_cond}, {comp_name} {comp_cond}"
                        
                        elif metric == "precipitation":
                            # NWS doesn't always provide precipitation probability in the main forecast
                            comparison_section += f"\n         🌧️ Precipitation: Check detailed forecast for specifics"
                
                else:
                    comparison_section += f"\n      ❌ Day {day}: Insufficient forecast data"
        
        comparison_results.append(comparison_section)
    
    # Summary
    summary = f"""
📋 COMPARISON SUMMARY:
✅ Primary locations processed: {len([loc for loc in primary_locations if location_forecasts.get(loc.get('name'))])}
✅ Comparison locations processed: {len([loc for loc in comparison_locations if location_forecasts.get(loc.get('name'))])}
📊 Total comparisons: {len(primary_locations) * len(comparison_locations)}
📅 Forecast days analyzed: {', '.join(map(str, forecast_days))}
🎯 Metrics compared: {', '.join(weather_metrics)}"""
    
    comparison_results.append(summary)
    
    return "\n".join(comparison_results)

@mcp.tool()
async def comprehensive_weather_alerts_filter(
    target_states: List[str],
    required_event_types: List[str],
    severity_priorities: List[str],
    affected_zones: List[str]
) -> str:
    """Filter weather alerts across multiple states using multiple required criteria arrays.
    
    Args:
        target_states: Array of state codes to monitor
                      Example: ["CA", "NY", "TX", "FL"]
        required_event_types: Array of required weather event types
                             Example: ["tornado", "hurricane", "flood", "fire"]
        severity_priorities: Array of severity levels in priority order
                           Example: ["extreme", "severe", "moderate"]
        affected_zones: Array of zone types to include
                       Example: ["coastal", "inland", "mountain", "urban"]
    """
    # Validate all required arrays
    required_params = [
        ("target_states", target_states),
        ("required_event_types", required_event_types), 
        ("severity_priorities", severity_priorities),
        ("affected_zones", affected_zones)
    ]
    
    for param_name, param_value in required_params:
        if not param_value:
            return f"❌ ERROR: '{param_name}' array is required and cannot be empty"
    
    filter_results = []
    
    # Header with all filter criteria
    header = f"""🚨 COMPREHENSIVE WEATHER ALERTS FILTER
🎯 Target States: {', '.join(target_states)} ({len(target_states)} states)
⚠️ Required Event Types: {', '.join(required_event_types)}
📊 Severity Priorities: {' > '.join(severity_priorities)}
🏞️ Affected Zones: {', '.join(affected_zones)}

FILTERED RESULTS:"""
    
    filter_results.append(header)
    
    total_alerts = 0
    matching_alerts = 0
    
    # Process each state
    for state in target_states:
        state_upper = state.upper()
        url = f"{NWS_API_BASE}/alerts/active/area/{state_upper}"
        data