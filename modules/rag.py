#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Created on Mon Mar  2 20:04:28 2026

@author: besh2109
"""

# modules/rag.py: Retrieval-Augmented Generation (RAG) module for loading and querying external files
# This handles feeding general system rules, story premise/structure/locations/characters, and lore/worldbuilding details to the LLM.
# Uses LangChain for indexing and retrieval (install via: pip install langchain langchain-community faiss-cpu sentence-transformers)

from langchain_community.document_loaders import DirectoryLoader
from langchain_community.vectorstores import FAISS
from langchain_huggingface import HuggingFaceEmbeddings
from langchain_core.documents import Document
from langchain_text_splitters import RecursiveCharacterTextSplitter
import os

class LoreRetriever:
    def __init__(self, data_dir: str, persist_dir: str = "./rag_index"):
        """
        Initializes the retriever by loading documents from subdirectories in data_dir
        (e.g., data/rules, data/story, data/lore) and building/loading a vector index.
        
        :param data_dir: Path to the data directory containing subfolders.
        :param persist_dir: Directory to persist the index for reuse.
        """
        self.data_dir = data_dir
        self.persist_dir = persist_dir
        self.embeddings = HuggingFaceEmbeddings(model_name="sentence-transformers/all-MiniLM-L6-v2")
        self.vectorstore = self._build_or_load_vectorstore()

    def _build_or_load_vectorstore(self):
        """Builds a new vectorstore if not persisted, or loads an existing one."""
        if os.path.exists(os.path.join(self.persist_dir, "index.faiss")):
            # Load existing vectorstore
            return FAISS.load_local(self.persist_dir, self.embeddings, allow_dangerous_deserialization=True)
        else:
            # Load documents from all subdirectories
            documents = []
            for subdir in ['rules', 'story', 'lore']:
                full_path = os.path.join(self.data_dir, subdir)
                if os.path.exists(full_path):
                    loader = DirectoryLoader(full_path, recursive=True)
                    documents.extend(loader.load())
            
            # Split documents into chunks
            text_splitter = RecursiveCharacterTextSplitter(chunk_size=1000, chunk_overlap=200)
            splits = text_splitter.split_documents(documents)
            
            # Create and persist vectorstore
            vectorstore = FAISS.from_documents(splits, self.embeddings)
            vectorstore.save_local(self.persist_dir)
            return vectorstore

    def retrieve(self, query: str, top_k: int = 3):
        """
        Retrieves relevant document chunks based on the query.
        
        :param query: The search query (e.g., user input or keyword like "story premise").
        :param top_k: Number of top results to return.
        :return: List of Document objects (with .page_content for content and .metadata).
        """
        return self.vectorstore.similarity_search(query, k=top_k)

# Example usage (for testing; remove in production)
if __name__ == "__main__":
    retriever = LoreRetriever(data_dir="data")
    results = retriever.retrieve("combat rules")
    for result in results:
        print(f"Content: {result.page_content}\nMetadata: {result.metadata}\n---")