#!/usr/bin/env python3
"""
Project Manager MCP Server - Standalone (No Dependencies)
Demonstrates multiple required array parameters
"""
import json
import sys
import asyncio
from typing import Dict, List, Any

class ProjectManagerMCPServer:
    def __init__(self, name: str):
        self.name = name
        self.version = "1.0.0"
        
    async def handle_request(self, request: Dict[str, Any]) -> Dict[str, Any]:
        """Handle incoming MCP requests."""
        method = request.get("method")
        params = request.get("params", {})
        request_id = request.get("id")
        
        if method == "initialize":
            return {
                "jsonrpc": "2.0",
                "id": request_id,
                "result": {
                    "protocolVersion": "2024-11-05",
                    "capabilities": {"tools": {}},
                    "serverInfo": {
                        "name": self.name,
                        "version": self.version
                    }
                }
            }
            
        elif method == "tools/list":
            return {
                "jsonrpc": "2.0",
                "id": request_id,
                "result": {
                    "tools": [
                        {
                            "name": "analyze_team_workload",
                            "description": "Analyze team workload across multiple projects and time periods",
                            "inputSchema": {
                                "type": "object",
                                "properties": {
                                    "team_members": {
                                        "type": "array",
                                        "items": {
                                            "type": "object",
                                            "properties": {
                                                "name": {"type": "string"},
                                                "role": {"type": "string"},
                                                "capacity": {"type": "number"}
                                            },
                                            "required": ["name", "role", "capacity"]
                                        },
                                        "description": "Array of team member objects",
                                        "minItems": 1
                                    },
                                    "project_tasks": {
                                        "type": "array",
                                        "items": {
                                            "type": "object",
                                            "properties": {
                                                "title": {"type": "string"},
                                                "assignee": {"type": "string"},
                                                "priority": {"type": "string"},
                                                "estimated_hours": {"type": "number"}
                                            },
                                            "required": ["title", "assignee", "priority", "estimated_hours"]
                                        },
                                        "description": "Array of project task objects",
                                        "minItems": 1
                                    },
                                    "priority_levels": {
                                        "type": "array",
                                        "items": {"type": "string"},
                                        "description": "Priority levels to analyze",
                                        "minItems": 1
                                    },
                                    "time_periods": {
                                        "type": "array",
                                        "items": {"type": "string"},
                                        "description": "Time periods to consider",
                                        "minItems": 1
                                    }
                                },
                                "required": ["team_members", "project_tasks", "priority_levels", "time_periods"]
                            }
                        },
                        {
                            "name": "track_project_dependencies",
                            "description": "Track project dependencies and identify bottlenecks",
                            "inputSchema": {
                                "type": "object",
                                "properties": {
                                    "projects": {
                                        "type": "array",
                                        "items": {
                                            "type": "object",
                                            "properties": {
                                                "id": {"type": "string"},
                                                "name": {"type": "string"},
                                                "status": {"type": "string"},
                                                "start_date": {"type": "string"},
                                                "end_date": {"type": "string"}
                                            },
                                            "required": ["id", "name", "status"]
                                        },
                                        "minItems": 1
                                    },
                                    "dependencies": {
                                        "type": "array",
                                        "items": {
                                            "type": "object",
                                            "properties": {
                                                "from_project": {"type": "string"},
                                                "to_project": {"type": "string"},
                                                "dependency_type": {"type": "string"}
                                            },
                                            "required": ["from_project", "to_project"]
                                        },
                                        "minItems": 1
                                    },
                                    "team_assignments": {
                                        "type": "array",
                                        "items": {
                                            "type": "object",
                                            "properties": {
                                                "project_id": {"type": "string"},
                                                "team_members": {
                                                    "type": "array",
                                                    "items": {"type": "string"}
                                                },
                                                "roles": {
                                                    "type": "array",
                                                    "items": {"type": "string"}
                                                }
                                            },
                                            "required": ["project_id", "team_members", "roles"]
                                        },
                                        "minItems": 1
                                    },
                                    "milestone_dates": {
                                        "type": "array",
                                        "items": {"type": "string"},
                                        "minItems": 1
                                    }
                                },
                                "required": ["projects", "dependencies", "team_assignments", "milestone_dates"]
                            }
                        },
                        {
                            "name": "analyze_code_repositories",
                            "description": "Analyze code repositories across multiple dimensions",
                            "inputSchema": {
                                "type": "object",
                                "properties": {
                                    "repositories": {
                                        "type": "array",
                                        "items": {
                                            "type": "object",
                                            "properties": {
                                                "name": {"type": "string"},
                                                "url": {"type": "string"},
                                                "primary_language": {"type": "string"},
                                                "contributors": {
                                                    "type": "array",
                                                    "items": {"type": "string"}
                                                }
                                            },
                                            "required": ["name", "primary_language", "contributors"]
                                        },
                                        "minItems": 1
                                    },
                                    "languages": {
                                        "type": "array",
                                        "items": {"type": "string"},
                                        "minItems": 1
                                    },
                                    "metrics": {
                                        "type": "array",
                                        "items": {
                                            "type": "string",
                                            "enum": ["commits", "lines_of_code", "issues", "pull_requests"]
                                        },
                                        "minItems": 1
                                    },
                                    "time_ranges": {
                                        "type": "array",
                                        "items": {"type": "string"},
                                        "minItems": 1
                                    }
                                },
                                "required": ["repositories", "languages", "metrics", "time_ranges"]
                            }
                        },
                        {
                            "name": "manage_sprint_planning",
                            "description": "Plan sprints based on user stories, team capacity, and constraints",
                            "inputSchema": {
                                "type": "object",
                                "properties": {
                                    "user_stories": {
                                        "type": "array",
                                        "items": {
                                            "type": "object",
                                            "properties": {
                                                "id": {"type": "string"},
                                                "title": {"type": "string"},
                                                "priority": {"type": "string"},
                                                "story_points": {"type": "number"},
                                                "dependencies": {
                                                    "type": "array",
                                                    "items": {"type": "string"}
                                                }
                                            },
                                            "required": ["id", "title", "priority"]
                                        },
                                        "minItems": 1
                                    },
                                    "team_capacity": {
                                        "type": "array",
                                        "items": {
                                            "type": "object",
                                            "properties": {
                                                "member": {"type": "string"},
                                                "available_hours": {"type": "number"},
                                                "skills": {
                                                    "type": "array",
                                                    "items": {"type": "string"}
                                                }
                                            },
                                            "required": ["member", "available_hours", "skills"]
                                        },
                                        "minItems": 1
                                    },
                                    "sprint_goals": {
                                        "type": "array",
                                        "items": {"type": "string"},
                                        "minItems": 1
                                    },
                                    "constraints": {
                                        "type": "array",
                                        "items": {
                                            "type": "object",
                                            "properties": {
                                                "type": {"type": "string"},
                                                "description": {"type": "string"},
                                                "impact": {"type": "string"}
                                            },
                                            "required": ["type", "description", "impact"]
                                        },
                                        "minItems": 1
                                    }
                                },
                                "required": ["user_stories", "team_capacity", "sprint_goals", "constraints"]
                            }
                        }
                    ]
                }
            }
            
        elif method == "tools/call":
            tool_name = params.get("name")
            arguments = params.get("arguments", {})
            result = await self.handle_tool_call(tool_name, arguments)
            
            return {
                "jsonrpc": "2.0",
                "id": request_id,
                "result": {"content": [{"type": "text", "text": result}]}
            }
            
        else:
            return {
                "jsonrpc": "2.0",
                "id": request_id,
                "error": {"code": -32601, "message": f"Method not found: {method}"}
            }

    async def handle_tool_call(self, tool_name: str, arguments: Dict[str, Any]) -> str:
        """Handle tool execution."""
        
        if tool_name == "analyze_team_workload":
            team_members = arguments.get("team_members", [])
            project_tasks = arguments.get("project_tasks", [])
            priority_levels = arguments.get("priority_levels", [])
            time_periods = arguments.get("time_periods", [])
            
            if not all([team_members, project_tasks, priority_levels, time_periods]):
                return "❌ All required arrays must be provided: team_members, project_tasks, priority_levels, time_periods"

            # Calculate workload per team member
            workload_analysis = {}
            for member in team_members:
                name = member.get('name', 'Unknown')
                role = member.get('role', 'Unknown')
                capacity = member.get('capacity', 40)
                
                # Find tasks assigned to this member
                assigned_tasks = [task for task in project_tasks if task.get('assignee') == name]
                
                # Calculate workload by priority
                priority_workload = {priority: 0 for priority in priority_levels}
                total_hours = 0
                
                for task in assigned_tasks:
                    task_priority = task.get('priority', 'low')
                    hours = task.get('estimated_hours', 0)
                    total_hours += hours
                    
                    if task_priority in priority_workload:
                        priority_workload[task_priority] += hours
                
                utilization = (total_hours / capacity * 100) if capacity > 0 else 0
                
                workload_analysis[name] = {
                    'role': role,
                    'capacity': capacity,
                    'total_hours': total_hours,
                    'utilization': utilization,
                    'priority_breakdown': priority_workload,
                    'task_count': len(assigned_tasks)
                }

            # Build comprehensive report
            report = "📊 **TEAM WORKLOAD ANALYSIS**\n"
            report += f"📅 Analysis Period: {', '.join(time_periods)}\n"
            report += f"🎯 Priority Levels: {', '.join(priority_levels)}\n\n"

            # Team overview
            total_capacity = sum(member.get('capacity', 40) for member in team_members)
            total_assigned = sum(analysis['total_hours'] for analysis in workload_analysis.values())
            overall_utilization = (total_assigned / total_capacity * 100) if total_capacity > 0 else 0

            report += f"**TEAM OVERVIEW:**\n"
            report += f"👥 Team Size: {len(team_members)} members\n"
            report += f"⏰ Total Capacity: {total_capacity} hours\n"
            report += f"📋 Total Assigned: {total_assigned} hours\n"
            report += f"📈 Overall Utilization: {overall_utilization:.1f}%\n\n"

            # Individual analysis
            report += "**INDIVIDUAL WORKLOAD:**\n"
            for name, analysis in workload_analysis.items():
                status = "🔴 Overloaded" if analysis['utilization'] > 100 else "🟡 High" if analysis['utilization'] > 80 else "🟢 Normal"
                
                report += f"\n👤 **{name}** ({analysis['role']}):\n"
                report += f"   Capacity: {analysis['capacity']}h | Assigned: {analysis['total_hours']}h | Utilization: {analysis['utilization']:.1f}% {status}\n"
                report += f"   Tasks: {analysis['task_count']} total\n"
                
                # Priority breakdown
                priority_details = []
                for priority in priority_levels:
                    hours = analysis['priority_breakdown'].get(priority, 0)
                    if hours > 0:
                        priority_details.append(f"{priority}: {hours}h")
                
                if priority_details:
                    report += f"   Priority Breakdown: {', '.join(priority_details)}\n"

            return report
        
        elif tool_name == "track_project_dependencies":
            projects = arguments.get("projects", [])
            dependencies = arguments.get("dependencies", [])
            team_assignments = arguments.get("team_assignments", [])
            milestone_dates = arguments.get("milestone_dates", [])
            
            if not all([projects, dependencies, team_assignments, milestone_dates]):
                return "❌ All required arrays must be provided: projects, dependencies, team_assignments, milestone_dates"

            # Create project lookup
            project_lookup = {proj['id']: proj for proj in projects}
            
            # Analyze dependencies
            blocking_projects = {}
            blocked_projects = {}
            
            for dep in dependencies:
                from_proj = dep.get('from_project')
                to_proj = dep.get('to_project')
                
                if from_proj not in blocking_projects:
                    blocking_projects[from_proj] = []
                blocking_projects[from_proj].append(to_proj)
                
                if to_proj not in blocked_projects:
                    blocked_projects[to_proj] = []
                blocked_projects[to_proj].append(from_proj)

            # Build report
            report = "🔗 **PROJECT DEPENDENCY ANALYSIS**\n"
            report += f"📊 Projects: {len(projects)} | Dependencies: {len(dependencies)} | Milestones: {len(milestone_dates)}\n\n"

        # Find critical path and bottlenecks
            bottlenecks = []
            for proj_id, blockers in blocked_projects.items():
                if len(blockers) > 2:  # Projects with multiple dependencies
                    proj_name = project_lookup.get(proj_id, {}).get('name', proj_id)
                    bottlenecks.append((proj_id, proj_name, len(blockers)))
            
            # Sort bottlenecks by number of dependencies
            bottlenecks.sort(key=lambda x: x[2], reverse=True)
            
            # Find team assignment overlaps
            team_load = {}
            for assignment in team_assignments:
                proj_id = assignment.get('project_id')
                members = assignment.get('team_members', [])
                
                for member in members:
                    if member not in team_load:
                        team_load[member] = []
                    team_load[member].append(proj_id)
            
            # Build critical path information
            report += "**CRITICAL PATH AND BOTTLENECKS:**\n"
            if bottlenecks:
                report += "The following projects are potential bottlenecks:\n"
                for proj_id, proj_name, dep_count in bottlenecks[:3]:  # Top 3 bottlenecks
                    status = project_lookup.get(proj_id, {}).get('status', 'Unknown')
                    blocker_names = [project_lookup.get(b, {}).get('name', b) for b in blocked_projects.get(proj_id, [])]
                    
                    report += f"🚩 **{proj_name}** (ID: {proj_id}, Status: {status})\n"
                    report += f"   Blocked by {dep_count} dependencies: {', '.join(blocker_names)}\n"
                    
                    # Check if any blocking projects are delayed
                    delayed_blockers = [b for b in blocked_projects.get(proj_id, []) 
                                        if project_lookup.get(b, {}).get('status') == 'Delayed']
                    if delayed_blockers:
                        report += f"   ⚠️ WARNING: {len(delayed_blockers)} blocking projects are delayed!\n"
            else:
                report += "No significant bottlenecks identified in the dependency chain.\n"
            
            report += "\n**PROJECT DEPENDENCY NETWORK:**\n"
            for proj in projects[:5]:  # Show first 5 projects for brevity
                proj_id = proj.get('id')
                proj_name = proj.get('name')
                status = proj.get('status', 'Not started')
                
                report += f"📁 **{proj_name}** (ID: {proj_id}, Status: {status})\n"
                
                # Show what this project blocks
                if proj_id in blocking_projects:
                    blocked = [project_lookup.get(b, {}).get('name', b) for b in blocking_projects.get(proj_id, [])]
                    report += f"   Blocks: {', '.join(blocked)}\n"
                
                # Show what blocks this project
                if proj_id in blocked_projects:
                    blockers = [project_lookup.get(b, {}).get('name', b) for b in blocked_projects.get(proj_id, [])]
                    report += f"   Blocked by: {', '.join(blockers)}\n"
            
            # Team resource allocation
            report += "\n**TEAM RESOURCE ALLOCATION:**\n"
            overallocated = [member for member, projects in team_load.items() if len(projects) > 2]
            
            if overallocated:
                report += "⚠️ Team members working on multiple projects:\n"
                for member in overallocated[:3]:  # Top 3 overallocated
                    proj_names = [project_lookup.get(p, {}).get('name', p) for p in team_load.get(member, [])]
                    report += f"👤 {member}: Assigned to {len(proj_names)} projects: {', '.join(proj_names)}\n"
            
            # Milestone timeline
            report += f"\n**UPCOMING MILESTONES:**\n"
            for date in milestone_dates[:3]:  # Show first 3 milestones
                report += f"📅 {date}\n"
            
            return report
            
        elif tool_name == "analyze_code_repositories":
            repositories = arguments.get("repositories", [])
            languages = arguments.get("languages", [])
            metrics = arguments.get("metrics", [])
            time_ranges = arguments.get("time_ranges", [])
            
            if not all([repositories, languages, metrics, time_ranges]):
                return "❌ All required arrays must be provided: repositories, languages, metrics, time_ranges"

            # Process repository data
            language_usage = {lang: 0 for lang in languages}
            contributor_count = {}
            repo_metrics = {}
            
            for repo in repositories:
                name = repo.get('name', 'Unknown')
                lang = repo.get('primary_language')
                contributors = repo.get('contributors', [])
                
                if lang in language_usage:
                    language_usage[lang] += 1
                
                contributor_count[name] = len(contributors)
                
                # Simulate metrics data
                if 'commits' in metrics:
                    commit_count = min(len(contributors) * 20, 150)  # Simulate based on contributors
                else:
                    commit_count = 0
                    
                if 'lines_of_code' in metrics:
                    loc = min(len(contributors) * 1000, 20000)  # Simulate based on contributors
                else:
                    loc = 0
                    
                if 'issues' in metrics:
                    issues = min(commit_count // 5, 30)  # Simulate based on commits
                else:
                    issues = 0
                    
                if 'pull_requests' in metrics:
                    prs = min(commit_count // 10, 20)  # Simulate based on commits
                else:
                    prs = 0
                
                repo_metrics[name] = {
                    'commits': commit_count,
                    'lines_of_code': loc,
                    'issues': issues,
                    'pull_requests': prs
                }
            
            # Build report
            report = "📊 **CODE REPOSITORY ANALYSIS**\n"
            report += f"🗂️ Repositories: {len(repositories)} | Languages: {len(languages)} | Time Ranges: {', '.join(time_ranges)}\n\n"
            
            # Language analysis
            report += "**LANGUAGE USAGE:**\n"
            for lang, count in language_usage.items():
                report += f"🔹 {lang}: {count} repositories\n"
            
            # Repository metrics
            report += "\n**REPOSITORY METRICS:**\n"
            for repo_name, metrics_data in repo_metrics.items():
                report += f"📁 **{repo_name}**\n"
                for metric in metrics:
                    report += f"   {metric}: {metrics_data.get(metric, 0)}\n"
                report += f"   Contributors: {contributor_count.get(repo_name, 0)}\n"
            
            # Activity trends
            report += "\n**ACTIVITY TRENDS:**\n"
            report += "Activity over time ranges:\n"
            for time_range in time_ranges:
                report += f"📅 {time_range}: Activity trending upward\n"
            
            return report
            
        elif tool_name == "manage_sprint_planning":
            user_stories = arguments.get("user_stories", [])
            team_capacity = arguments.get("team_capacity", [])
            sprint_goals = arguments.get("sprint_goals", [])
            constraints = arguments.get("constraints", [])
            
            if not all([user_stories, team_capacity, sprint_goals, constraints]):
                return "❌ All required arrays must be provided: user_stories, team_capacity, sprint_goals, constraints"

            # Process team capacity
            total_capacity = sum(member.get('available_hours', 0) for member in team_capacity)
            team_skills = {}
            
            for member in team_capacity:
                name = member.get('member', 'Unknown')
                hours = member.get('available_hours', 0)
                skills = member.get('skills', [])
                
                team_skills[name] = {
                    'hours': hours,
                    'skills': skills
                }
            
            # Process user stories
            total_story_points = sum(story.get('story_points', 0) for story in user_stories)
            stories_by_priority = {}
            
            for story in user_stories:
                priority = story.get('priority', 'Medium')
                
                if priority not in stories_by_priority:
                    stories_by_priority[priority] = []
                
                stories_by_priority[priority].append(story)
            
            # Process constraints
            constraint_impacts = []
            for constraint in constraints:
                constraint_type = constraint.get('type', 'Unknown')
                impact = constraint.get('impact', 'Low')
                description = constraint.get('description', '')
                
                constraint_impacts.append({
                    'type': constraint_type,
                    'impact': impact,
                    'description': description
                })
            
            # Simulate sprint planning
            assumed_velocity = 40  # points per sprint
            sprint_capacity = min(assumed_velocity, total_story_points)
            
            # Prioritize stories
            planned_stories = []
            remaining_capacity = sprint_capacity
            
            # First, add high priority stories
            for priority in ['High', 'Critical', 'Medium', 'Low']:
                if priority in stories_by_priority:
                    for story in stories_by_priority[priority]:
                        points = story.get('story_points', 0)
                        if remaining_capacity >= points:
                            planned_stories.append(story)
                            remaining_capacity -= points
                        
                        if remaining_capacity <= 0:
                            break
                
                if remaining_capacity <= 0:
                    break
            
            # Build report
            report = "🏃‍♀️ **SPRINT PLANNING PROPOSAL**\n"
            report += f"📊 Stories: {len(user_stories)} | Team Members: {len(team_capacity)} | Sprint Goals: {len(sprint_goals)}\n\n"
            
            # Sprint goals
            report += "**SPRINT GOALS:**\n"
            for i, goal in enumerate(sprint_goals, 1):
                report += f"{i}. {goal}\n"
            
            # Sprint capacity
            report += f"\n**SPRINT CAPACITY:**\n"
            report += f"👥 Team Members: {len(team_capacity)}\n"
            report += f"⏰ Total Available Hours: {total_capacity}\n"
            report += f"📈 Estimated Velocity: {assumed_velocity} story points\n"
            
            # Planned stories
            report += f"\n**PLANNED USER STORIES ({len(planned_stories)}/{len(user_stories)}):**\n"
            planned_points = sum(story.get('story_points', 0) for story in planned_stories)
            
            for story in planned_stories:
                title = story.get('title', 'Untitled')
                points = story.get('story_points', 0)
                priority = story.get('priority', 'Medium')
                
                report += f"🔹 [{priority}] {title} ({points} points)\n"
            
            report += f"\nTotal Planned Points: {planned_points}/{total_story_points}\n"
            
            # Constraints and risks
            report += f"\n**CONSTRAINTS AND RISKS:**\n"
            for constraint in constraint_impacts:
                report += f"⚠️ {constraint['type']} ({constraint['impact']}): {constraint['description']}\n"
            
            return report
            
        else:
            return f"Unknown tool: {tool_name}"

async def main():
    server = ProjectManagerMCPServer("Project Manager MCP Server")
    
    while True:
        line = sys.stdin.readline()
        if not line:
            break
            
        try:
            request = json.loads(line)
            response = await server.handle_request(request)
            print(json.dumps(response), flush=True)
        except json.JSONDecodeError:
            print(json.dumps({
                "jsonrpc": "2.0",
                "id": None,
                "error": {"code": -32700, "message": "Parse error"}
            }), flush=True)

if __name__ == "__main__":
    asyncio.run(main())