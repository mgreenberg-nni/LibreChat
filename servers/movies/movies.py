from typing import Any, Dict, List, Optional
import asyncio
import random
import logging
from mcp.server.fastmcp import FastMCP

# Set up logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger("movies-mcp")

# Initialize FastMCP server
mcp = FastMCP("movies")
logger.info("Initializing Movie MCP Server")

# Mock movie database
MOVIES_DB = {
    "action": [
        {"id": "act1", "title": "Die Hard", "year": 1988, "director": "John McTiernan", "rating": 8.2, 
         "plot": "NYPD officer John McClane fights terrorists in an LA skyscraper."},
        {"id": "act2", "title": "The Matrix", "year": 1999, "director": "The Wachowskis", "rating": 8.7, 
         "plot": "A computer hacker learns about the true nature of reality."},
        {"id": "act3", "title": "Mad Max: Fury Road", "year": 2015, "director": "George Miller", "rating": 8.1, 
         "plot": "In a post-apocalyptic wasteland, a woman rebels against a tyrannical ruler."}
    ],
    "comedy": [
        {"id": "com1", "title": "Superbad", "year": 2007, "director": "Greg Mottola", "rating": 7.6, 
         "plot": "Two co-dependent high school seniors try to score alcohol for a party."},
        {"id": "com2", "title": "The Grand Budapest Hotel", "year": 2014, "director": "Wes Anderson", "rating": 8.1, 
         "plot": "A concierge and his lobby boy find themselves in the middle of a murder investigation."},
        {"id": "com3", "title": "Dumb and Dumber", "year": 1994, "director": "Peter Farrelly", "rating": 7.3, 
         "plot": "Two unintelligent friends embark on a cross-country trip to return a briefcase."}
    ],
    "drama": [
        {"id": "dra1", "title": "The Shawshank Redemption", "year": 1994, "director": "Frank Darabont", "rating": 9.3, 
         "plot": "Two imprisoned men bond over a number of years."},
        {"id": "dra2", "title": "The Godfather", "year": 1972, "director": "Francis Ford Coppola", "rating": 9.2, 
         "plot": "The aging patriarch of an organized crime dynasty transfers control to his reluctant son."},
        {"id": "dra3", "title": "Schindler's List", "year": 1993, "director": "Steven Spielberg", "rating": 8.9, 
         "plot": "In German-occupied Poland, a businessman saves many Jewish lives."}
    ],
    "sci-fi": [
        {"id": "sci1", "title": "Blade Runner", "year": 1982, "director": "Ridley Scott", "rating": 8.1, 
         "plot": "A blade runner must pursue and terminate four replicants who stole a ship in space."},
        {"id": "sci2", "title": "Interstellar", "year": 2014, "director": "Christopher Nolan", "rating": 8.6, 
         "plot": "A team of explorers travel through a wormhole in space to ensure humanity's survival."},
        {"id": "sci3", "title": "Arrival", "year": 2016, "director": "Denis Villeneuve", "rating": 7.9, 
         "plot": "A linguist is recruited by the military to communicate with alien lifeforms."}
    ],
    "horror": [
        {"id": "hor1", "title": "The Shining", "year": 1980, "director": "Stanley Kubrick", "rating": 8.4, 
         "plot": "A family heads to an isolated hotel for the winter where an evil presence influences the father."},
        {"id": "hor2", "title": "Get Out", "year": 2017, "director": "Jordan Peele", "rating": 7.7, 
         "plot": "A young African-American visits his white girlfriend's parents for the weekend."},
        {"id": "hor3", "title": "Hereditary", "year": 2018, "director": "Ari Aster", "rating": 7.3, 
         "plot": "A family begins to unravel following the death of their secretive grandmother."}
    ]
}

# Tool functions for movie recommendations

@mcp.tool()
async def get_genre_recommendations(genre: str) -> str:
    """Get movie recommendations for a specific genre.

    Args:
        genre: Movie genre (e.g., action, comedy, drama, sci-fi, horror)
    """
    logger.info(f"Fetching recommendations for genre: {genre}")
    # Simulate network delay
    await asyncio.sleep(0.3)
    
    genre = genre.lower()
    if genre not in MOVIES_DB:
        return f"Sorry, I don't have recommendations for the '{genre}' genre. Available genres are: {', '.join(MOVIES_DB.keys())}"
    
    movies = MOVIES_DB[genre]
    
    recommendations = []
    for movie in movies:
        recommendations.append(
            f"📽️ {movie['title']} ({movie['year']})\n"
            f"🎬 Director: {movie['director']}\n"
            f"⭐ Rating: {movie['rating']}/10\n"
            f"📖 Plot: {movie['plot']}\n"
        )
    
    return f"Here are some recommended {genre} movies:\n\n" + "\n".join(recommendations)

@mcp.tool()
async def get_top_rated_movies() -> str:
    """Get a list of top-rated movies across all genres."""
    logger.info("Fetching top rated movies")
    # Simulate network delay
    await asyncio.sleep(0.3)
    
    all_movies = []
    for genre, movies in MOVIES_DB.items():
        all_movies.extend(movies)
    
    # Sort by rating (highest first)
    top_movies = sorted(all_movies, key=lambda x: x['rating'], reverse=True)[:5]
    
    recommendations = []
    for i, movie in enumerate(top_movies, 1):
        recommendations.append(
            f"{i}. {movie['title']} ({movie['year']})\n"
            f"🎬 Director: {movie['director']}\n"
            f"⭐ Rating: {movie['rating']}/10\n"
            f"📖 Plot: {movie['plot']}\n"
        )
    
    return "Here are the top-rated movies:\n\n" + "\n".join(recommendations)

@mcp.tool()
async def get_movie_details(movie_id: str) -> str:
    """Get detailed information about a specific movie.

    Args:
        movie_id: The ID of the movie (e.g., act1, com2, dra3)
    """
    logger.info(f"Fetching details for movie ID: {movie_id}")
    # Simulate network delay
    await asyncio.sleep(0.3)
    
    # Search for the movie by ID
    for genre, movies in MOVIES_DB.items():
        for movie in movies:
            if movie['id'] == movie_id:
                return (
                    f"Movie Details:\n\n"
                    f"📽️ {movie['title']} ({movie['year']})\n"
                    f"🎭 Genre: {genre}\n"
                    f"🎬 Director: {movie['director']}\n"
                    f"⭐ Rating: {movie['rating']}/10\n"
                    f"📖 Plot: {movie['plot']}\n"
                )
    
    return f"No movie found with ID: {movie_id}"

# Simple prompts that should work with most FastMCP versions

@mcp.prompt("action-movies")
def action_movies_prompt() -> dict:
    """Get recommendations for action movies."""
    logger.info("Serving 'action-movies' prompt")
    return {
        "description": "Action movie recommendations",
        "messages": [
            {
                "role": "user",
                "content": {
                    "type": "text",
                    "text": "What are some good action movies to watch? Please include titles, directors, and ratings."
                }
            }
        ]
    }

@mcp.prompt("comedy-movies")
def comedy_movies_prompt() -> dict:
    """Get recommendations for comedy movies."""
    logger.info("Serving 'comedy-movies' prompt")
    return {
        "description": "Comedy movie recommendations",
        "messages": [
            {
                "role": "user",
                "content": {
                    "type": "text",
                    "text": "I'm in the mood for a comedy. What are some funny movies you'd recommend? Include details about each one."
                }
            }
        ]
    }

@mcp.prompt("drama-movies")
def drama_movies_prompt() -> dict:
    """Get recommendations for drama movies."""
    logger.info("Serving 'drama-movies' prompt")
    return {
        "description": "Drama movie recommendations",
        "messages": [
            {
                "role": "user",
                "content": {
                    "type": "text",
                    "text": "What are some powerful drama films I should watch? Please include the plot and ratings."
                }
            }
        ]
    }

@mcp.prompt("sci-fi-movies")
def sci_fi_movies_prompt() -> dict:
    """Get recommendations for sci-fi movies."""
    logger.info("Serving 'sci-fi-movies' prompt")
    return {
        "description": "Science fiction movie recommendations",
        "messages": [
            {
                "role": "user",
                "content": {
                    "type": "text",
                    "text": "I love science fiction films. What are some must-watch sci-fi movies? Include when they were released and what they're about."
                }
            }
        ]
    }

@mcp.prompt("horror-movies")
def horror_movies_prompt() -> dict:
    """Get recommendations for horror movies."""
    logger.info("Serving 'horror-movies' prompt")
    return {
        "description": "Horror movie recommendations",
        "messages": [
            {
                "role": "user",
                "content": {
                    "type": "text",
                    "text": "I want to watch something scary. What horror movies do you recommend? Include their ratings and a brief description."
                }
            }
        ]
    }

@mcp.prompt("top-rated-movies")
def top_rated_movies_prompt() -> dict:
    """Get a list of top-rated movies across all genres."""
    logger.info("Serving 'top-rated-movies' prompt")
    return {
        "description": "Top rated movies across all genres",
        "messages": [
            {
                "role": "user",
                "content": {
                    "type": "text",
                    "text": "What are the highest rated movies of all time? Please provide a list with details about each one."
                }
            }
        ]
    }

def main():
    """Main function to run the MCP server."""
    logger.info("Starting Movie MCP Server")
    mcp.run()

if __name__ == "__main__":
    main()
