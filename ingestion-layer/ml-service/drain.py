"""Streaming Drain template miner.

Lightweight implementation tailored for low-latency per-log template extraction.
It groups log lines into clusters and generalizes variable tokens as "<*>".
"""

from __future__ import annotations

import re
import threading
from dataclasses import dataclass, field
from typing import Dict, List, Optional


_HEX_TOKEN_RE = re.compile(r"^(?:0x)?[0-9a-fA-F]{8,}$")
_NUM_TOKEN_RE = re.compile(r"^[+-]?\d+(?:\.\d+)?$")
_UUID_TOKEN_RE = re.compile(
    r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$"
)
_IP_TOKEN_RE = re.compile(r"^(?:\d{1,3}\.){3}\d{1,3}$")


@dataclass
class _DrainCluster:
    template_tokens: List[str]
    size: int = 1


@dataclass
class _DrainNode:
    children: Dict[str, "_DrainNode"] = field(default_factory=dict)
    clusters: List[_DrainCluster] = field(default_factory=list)


class DrainTemplateMiner:
    """Streaming log template miner using a Drain-style parse tree."""

    def __init__(
        self,
        similarity_threshold: float = 0.55,
        max_depth: int = 4,
        max_children: int = 100,
        wildcard: str = "<*>",
    ) -> None:
        self.similarity_threshold = similarity_threshold
        self.max_depth = max(3, int(max_depth))
        self.max_children = max(8, int(max_children))
        self.wildcard = wildcard
        self._root = _DrainNode()
        self._lock = threading.Lock()

    def add_log_message(self, message: str) -> str:
        """Add a message and return its generalized template."""
        tokens = self._tokenize(message)
        if not tokens:
            return ""

        with self._lock:
            leaf = self._walk_or_create(tokens)
            cluster = self._best_cluster(leaf.clusters, tokens)

            if cluster is None:
                cluster = _DrainCluster(template_tokens=list(tokens))
                leaf.clusters.append(cluster)
                return " ".join(cluster.template_tokens)

            cluster.template_tokens = self._merge_tokens(cluster.template_tokens, tokens)
            cluster.size += 1
            return " ".join(cluster.template_tokens)

    def _tokenize(self, message: str) -> List[str]:
        return [t for t in str(message or "").strip().split() if t]

    def _walk_or_create(self, tokens: List[str]) -> _DrainNode:
        # Level 1: token count bucket.
        token_count_key = str(len(tokens))
        node = self._root.children.get(token_count_key)
        if node is None:
            node = _DrainNode()
            self._root.children[token_count_key] = node

        # Remaining levels: first N tokens (bounded by depth) with wildcard fallback.
        depth_limit = min(self.max_depth - 2, len(tokens))
        for idx in range(depth_limit):
            token = tokens[idx]
            key = self._route_key(token)

            child = node.children.get(key)
            if child is None:
                # If token-specific branch would explode child fan-out, fold into wildcard.
                if key != self.wildcard and len(node.children) >= self.max_children and self.wildcard in node.children:
                    key = self.wildcard
                    child = node.children[key]
                else:
                    child = _DrainNode()
                    node.children[key] = child
            node = child
        return node

    def _route_key(self, token: str) -> str:
        if self._is_parameter_token(token):
            return self.wildcard
        return token

    def _is_parameter_token(self, token: str) -> bool:
        # Fast path for common numeric-like and id-like dynamic values.
        return bool(
            _NUM_TOKEN_RE.match(token)
            or _HEX_TOKEN_RE.match(token)
            or _UUID_TOKEN_RE.match(token)
            or _IP_TOKEN_RE.match(token)
        )

    def _best_cluster(self, clusters: List[_DrainCluster], tokens: List[str]) -> Optional[_DrainCluster]:
        best: Optional[_DrainCluster] = None
        best_similarity = -1.0
        best_wildcards = 10**9

        for cluster in clusters:
            similarity, wildcard_count = self._similarity(cluster.template_tokens, tokens)
            if similarity > best_similarity or (similarity == best_similarity and wildcard_count < best_wildcards):
                best_similarity = similarity
                best_wildcards = wildcard_count
                best = cluster

        if best is not None and best_similarity >= self.similarity_threshold:
            return best
        return None

    def _similarity(self, template_tokens: List[str], tokens: List[str]) -> tuple[float, int]:
        if not template_tokens or len(template_tokens) != len(tokens):
            return 0.0, 0

        matches = 0
        wildcard_count = 0
        for tpl, tok in zip(template_tokens, tokens):
            if tpl == self.wildcard:
                wildcard_count += 1
            elif tpl == tok:
                matches += 1
        return matches / float(len(tokens)), wildcard_count

    def _merge_tokens(self, template_tokens: List[str], tokens: List[str]) -> List[str]:
        merged: List[str] = []
        for tpl, tok in zip(template_tokens, tokens):
            if tpl == tok:
                merged.append(tpl)
            else:
                merged.append(self.wildcard)
        return merged
