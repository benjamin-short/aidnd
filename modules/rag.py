#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
modules/rag.py: Retrieval-Augmented Generation over data/rules, story, lore.

Uses LangChain + FAISS when documents exist; returns [] safely when empty.
"""

from __future__ import annotations

import os
from typing import Any

from langchain_community.document_loaders import DirectoryLoader
from langchain_community.vectorstores import FAISS
from langchain_core.documents import Document
from langchain_huggingface import HuggingFaceEmbeddings
from langchain_text_splitters import RecursiveCharacterTextSplitter


class LoreRetriever:
    def __init__(self, data_dir: str, persist_dir: str = "./rag_index"):
        """
        Load documents from data_dir subfolders and build/load a FAISS index.

        If there is no content yet, embeddings are skipped and retrieve() returns [].
        """
        self.data_dir = data_dir
        self.persist_dir = persist_dir
        self.embeddings: HuggingFaceEmbeddings | None = None
        self.vectorstore: FAISS | None = self._build_or_load_vectorstore()

    def _get_embeddings(self) -> HuggingFaceEmbeddings:
        if self.embeddings is None:
            self.embeddings = HuggingFaceEmbeddings(
                model_name="sentence-transformers/all-MiniLM-L6-v2"
            )
        return self.embeddings

    def _build_or_load_vectorstore(self) -> FAISS | None:
        index_path = os.path.join(self.persist_dir, "index.faiss")
        if os.path.exists(index_path):
            return FAISS.load_local(
                self.persist_dir,
                self._get_embeddings(),
                allow_dangerous_deserialization=True,
            )

        documents: list[Document] = []
        for subdir in ("rules", "story", "lore"):
            full_path = os.path.join(self.data_dir, subdir)
            if not os.path.exists(full_path):
                continue
            # Skip empty dirs (only .gitkeep, etc.)
            has_files = any(
                not name.startswith(".")
                and name != ".gitkeep"
                and os.path.isfile(os.path.join(root, name))
                for root, _, files in os.walk(full_path)
                for name in files
            )
            if not has_files:
                continue
            loader = DirectoryLoader(full_path, recursive=True)
            documents.extend(loader.load())

        if not documents:
            return None

        text_splitter = RecursiveCharacterTextSplitter(
            chunk_size=1000, chunk_overlap=200
        )
        splits = text_splitter.split_documents(documents)
        if not splits:
            return None

        vectorstore = FAISS.from_documents(splits, self._get_embeddings())
        os.makedirs(self.persist_dir, exist_ok=True)
        vectorstore.save_local(self.persist_dir)
        return vectorstore

    def retrieve(self, query: str, top_k: int = 3) -> list[Any]:
        """Return top_k Document chunks, or [] if no index is available."""
        if self.vectorstore is None:
            return []
        return self.vectorstore.similarity_search(query, k=top_k)


if __name__ == "__main__":
    retriever = LoreRetriever(data_dir="data")
    results = retriever.retrieve("combat rules")
    if not results:
        print("No lore indexed yet (add files under data/rules, story, lore).")
    for result in results:
        print(f"Content: {result.page_content}\nMetadata: {result.metadata}\n---")
