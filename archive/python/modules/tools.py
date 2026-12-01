#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Created on Mon Mar  2 20:58:32 2026

@author: besh2109
"""

# modules/tools.py: Module for game mechanics tools
# This includes dice rolls, skill checks, and lookups for character sheets and monster stats.
# These functions enforce hard-coded rules and can be called from the main app or chat logic.

import json
import os
import random
from modules.character import Character  # Import Character class for type hinting
from config import DATA_DIR  # Import data directory path

def roll_dice(sides: int, num_dice: int = 1, modifier: int = 0) -> int:
    """
    Simulates rolling dice with optional modifier.
    
    :param sides: Number of sides on each die (e.g., 20 for d20).
    :param num_dice: Number of dice to roll (default: 1).
    :param modifier: Bonus or penalty to add to the total (default: 0).
    :return: The total result of the roll.
    """
    total = sum(random.randint(1, sides) for _ in range(num_dice)) + modifier
    return total

def skill_check(character: Character, skill: str, dc: int) -> tuple[bool, int]:
    """
    Performs a skill check for the character against a Difficulty Class (DC).
    
    :param character: The Character object.
    :param skill: The skill name (e.g., 'strength', 'dexterity').
    :param dc: The Difficulty Class to beat.
    :return: Tuple of (success: bool, roll_result: int).
    """
    bonus = character.stats.get(skill.lower(), 0)  # Get skill bonus from stats
    roll = roll_dice(20, modifier=bonus)
    success = roll >= dc
    return success, roll

def lookup_character_sheet(char_name: str) -> dict:
    """
    Looks up a character's sheet from JSON file.
    
    :param char_name: The name of the character (used for filename).
    :return: Dict of character data.
    :raises FileNotFoundError: If the file doesn't exist.
    """
    file_path = os.path.join(DATA_DIR, 'characters', f"{char_name.lower()}.json")
    with open(file_path, 'r') as f:
        return json.load(f)

def lookup_monster_stats(monster_name: str) -> dict:
    """
    Looks up a monster's stats from JSON file.
    
    :param monster_name: The name of the monster (used for filename).
    :return: Dict of monster stats.
    :raises FileNotFoundError: If the file doesn't exist.
    """
    file_path = os.path.join(DATA_DIR, 'monsters', f"{monster_name.lower()}.json")
    with open(file_path, 'r') as f:
        return json.load(f)

# Example usage (for testing; remove in production)
if __name__ == "__main__":
    # Test dice roll
    print("d20 Roll:", roll_dice(20))
    
    # Test skill check (assuming a Character instance)
    test_char = Character(name="TestHero", stats={'strength': 5})
    success, roll = skill_check(test_char, 'strength', 15)
    print(f"Skill Check: Roll={roll}, Success={success}")
    
    # Test lookups (assuming files exist)
    try:
        print("Character Sheet:", lookup_character_sheet("hero"))
        print("Monster Stats:", lookup_monster_stats("goblin"))
    except FileNotFoundError as e:
        print(f"File not found: {e}")