#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Created on Mon Mar  2 21:03:57 2026

@author: besh2109
"""

# modules/character.py: Module for character building and management
# This handles creating, loading, and saving player characters with stats, skills, etc.

import json
import os
from config import DATA_DIR  # Import data directory path

class Character:
    def __init__(self, name: str, race: str = "Human", char_class: str = "Fighter", 
                 stats: dict = None, skills: dict = None, inventory: list = None,
                 hp: int = 10, ac: int = 10, attack_bonus: int = 0, damage_dice: tuple = (1, 6)):
        """
        Represents a player character with attributes and stats.
        
        :param name: Character's name.
        :param race: Character's race (e.g., 'Elf').
        :param char_class: Character's class (e.g., 'Wizard').
        :param stats: Dict of core stats (e.g., {'str': 15, 'dex': 14}).
        :param skills: Dict of skill bonuses (e.g., {'stealth': 4}).
        :param inventory: List of items (e.g., ['sword', 'potion']).
        :param hp: Hit points.
        :param ac: Armor class.
        :param attack_bonus: Bonus to attack rolls.
        :param damage_dice: Tuple for damage (e.g., (1, 8) for 1d8).
        """
        self.name = name
        self.race = race
        self.char_class = char_class
        self.stats = stats or {'str': 10, 'dex': 10, 'con': 10, 'int': 10, 'wis': 10, 'cha': 10}
        self.skills = skills or {}
        self.inventory = inventory or []
        self.hp = hp
        self.max_hp = hp
        self.ac = ac
        self.attack_bonus = attack_bonus
        self.damage_dice = damage_dice

    def to_dict(self) -> dict:
        """Converts the character to a dictionary for saving."""
        return {
            'name': self.name,
            'race': self.race,
            'char_class': self.char_class,
            'stats': self.stats,
            'skills': self.skills,
            'inventory': self.inventory,
            'hp': self.hp,
            'max_hp': self.max_hp,
            'ac': self.ac,
            'attack_bonus': self.attack_bonus,
            'damage_dice': self.damage_dice
        }

def build_character(inputs: dict) -> Character:
    """
    Builds a new Character instance from input dictionary.
    
    :param inputs: Dict with keys like 'name', 'race', 'stats', etc.
    :return: Created Character object.
    """
    return Character(
        name=inputs.get('name', 'Unnamed'),
        race=inputs.get('race', 'Human'),
        char_class=inputs.get('class', 'Fighter'),  # Note: 'class' is reserved, so use 'char_class'
        stats=inputs.get('stats'),
        skills=inputs.get('skills'),
        inventory=inputs.get('inventory'),
        hp=inputs.get('hp', 10),
        ac=inputs.get('ac', 10),
        attack_bonus=inputs.get('attack_bonus', 0),
        damage_dice=inputs.get('damage_dice', (1, 6))
    )

def save_character(character: Character, file_name: str = None):
    """
    Saves the character to a JSON file in the characters directory.
    
    :param character: The Character object to save.
    :param file_name: Optional custom file name (defaults to character.name.lower() + '.json').
    """
    file_name = file_name or f"{character.name.lower()}.json"
    file_path = os.path.join(DATA_DIR, 'characters', file_name)
    os.makedirs(os.path.dirname(file_path), exist_ok=True)
    with open(file_path, 'w') as f:
        json.dump(character.to_dict(), f, indent=4)

def load_character(file_name: str) -> Character:
    """
    Loads a character from a JSON file.
    
    :param file_name: The file name (e.g., 'hero.json').
    :return: Loaded Character object.
    :raises FileNotFoundError: If the file doesn't exist.
    """
    file_path = os.path.join(DATA_DIR, 'characters', file_name)
    with open(file_path, 'r') as f:
        data = json.load(f)
    return build_character(data)  # Reuse build_character to create instance

# Example usage (for testing; remove in production)
if __name__ == "__main__":
    # Build and save a test character
    test_inputs = {
        'name': 'Hero',
        'race': 'Elf',
        'class': 'Rogue',
        'stats': {'str': 12, 'dex': 16},
        'hp': 25,
        'ac': 14
    }
    char = build_character(test_inputs)
    save_character(char, 'test_hero.json')
    
    # Load and print
    loaded_char = load_character('test_hero.json')
    print("Loaded Character:", loaded_char.name, loaded_char.stats)