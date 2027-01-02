"""
Hybrid Recommendation Engine for SearchFlow.

Combines collaborative filtering and content-based filtering to provide
personalized destination recommendations.
"""

import os
from collections.abc import Collection
from dataclasses import dataclass
from itertools import islice
from typing import Dict, List, Optional, Tuple

import joblib
import numpy as np
import pandas as pd
from sklearn.decomposition import TruncatedSVD
from sklearn.metrics.pairwise import cosine_similarity
from sklearn.preprocessing import StandardScaler


@dataclass
class RecommendationResult:
    """Result from recommendation engine."""
    user_id: str
    recommendations: List[Dict]
    scores: List[float]
    algorithm: str


def top_items(
    scores: np.ndarray, index_to_item: Dict[int, str], top_n: int, allowed: Optional[Collection[str]]
) -> List[Tuple[str, float]]:
    """Best-scoring items first. Only allowed items take up places, None allows all."""
    ranked = ((index_to_item[i], float(scores[i])) for i in np.argsort(scores)[::-1])
    return list(islice((pair for pair in ranked if allowed is None or pair[0] in allowed), top_n))


class CollaborativeFilter:
    """
    Collaborative filtering using matrix factorization (SVD).

    Learns latent factors from user-item interactions to find
    similar users and recommend items they liked.
    """

    def __init__(self, n_factors: int = 50, random_state: int = 42):
        self.n_factors = n_factors
        self.random_state = random_state
        self.svd = TruncatedSVD(n_components=n_factors, random_state=random_state)
        self.user_factors = None
        self.item_factors = None
        self.user_index = {}
        self.item_index = {}
        self.index_to_item = {}

    def fit(self, interactions_df: pd.DataFrame) -> 'CollaborativeFilter':
        """
        Fit the collaborative filter on user-item interactions.

        Args:
            interactions_df: DataFrame with columns [user_id, item_id, rating]
        """
        # Create user and item indices
        users = interactions_df['user_id'].unique()
        items = interactions_df['item_id'].unique()

        self.user_index = {u: i for i, u in enumerate(users)}
        self.item_index = {it: i for i, it in enumerate(items)}
        self.index_to_item = {i: it for it, i in self.item_index.items()}

        # Build user-item matrix
        n_users = len(users)
        n_items = len(items)
        matrix = np.zeros((n_users, n_items))

        for _, row in interactions_df.iterrows():
            u_idx = self.user_index[row['user_id']]
            i_idx = self.item_index[row['item_id']]
            matrix[u_idx, i_idx] = row['rating']

        # Factorize
        self.user_factors = self.svd.fit_transform(matrix)
        self.item_factors = self.svd.components_.T

        return self

    def predict(
        self, user_id: str, top_n: int = 10, allowed: Optional[Collection[str]] = None
    ) -> List[Tuple[str, float]]:
        """
        Predict top-N items for a user.

        Args:
            user_id: User identifier
            top_n: Number of recommendations
            allowed: Items that may be returned, all if None

        Returns:
            List of (item_id, score) tuples
        """
        if user_id not in self.user_index:
            return []

        u_idx = self.user_index[user_id]
        user_vec = self.user_factors[u_idx]

        # Score all items
        scores = np.dot(self.item_factors, user_vec)

        return top_items(scores, self.index_to_item, top_n, allowed)


class ContentBasedFilter:
    """
    Content-based filtering using item features.

    Recommends items similar to those the user has interacted with,
    based on item attributes (destination features, price, etc.).
    """

    def __init__(self):
        self.item_features = None
        self.item_index = {}
        self.index_to_item = {}
        self.scaler = StandardScaler()
        self.similarity_matrix = None

    def fit(self, items_df: pd.DataFrame, feature_cols: List[str]) -> 'ContentBasedFilter':
        """
        Fit the content-based filter on item features.

        Args:
            items_df: DataFrame with item features
            feature_cols: Columns to use as features
        """
        self.item_index = {it: i for i, it in enumerate(items_df['item_id'])}
        self.index_to_item = {i: it for it, i in self.item_index.items()}

        # Extract and normalize features
        features = items_df[feature_cols].values
        self.item_features = self.scaler.fit_transform(features)

        # Compute similarity matrix
        self.similarity_matrix = cosine_similarity(self.item_features)

        return self

    def predict(
        self, liked_items: List[str], top_n: int = 10, allowed: Optional[Collection[str]] = None
    ) -> List[Tuple[str, float]]:
        """
        Predict similar items based on user's liked items.

        Args:
            liked_items: List of item_ids the user has interacted with
            top_n: Number of recommendations
            allowed: Items that may be returned, all if None

        Returns:
            List of (item_id, score) tuples
        """
        if not liked_items:
            return []

        # Get indices of liked items
        liked_indices = [self.item_index[it] for it in liked_items if it in self.item_index]

        if not liked_indices:
            return []

        # Average similarity to liked items
        avg_similarity = np.mean(self.similarity_matrix[liked_indices], axis=0)

        # Exclude already liked items
        for idx in liked_indices:
            avg_similarity[idx] = -1

        return top_items(avg_similarity, self.index_to_item, top_n, allowed)


class HybridRecommender:
    """
    Hybrid recommendation engine combining collaborative and content-based filtering.

    Blends both approaches for improved accuracy:
    - Collaborative: Captures user behavior patterns
    - Content-based: Handles cold-start with item features
    """

    # On the class so that models saved before this setting existed still load.
    recommendable: Optional[Collection[str]] = None

    def __init__(
        self,
        n_factors: int = 50,
        collab_weight: float = 0.6,
        content_weight: float = 0.4
    ):
        self.collaborative = CollaborativeFilter(n_factors=n_factors)
        self.content_based = ContentBasedFilter()
        self.collab_weight = collab_weight
        self.content_weight = content_weight
        self.user_history = {}  # user_id -> list of item_ids

    def fit(
        self,
        interactions_df: pd.DataFrame,
        items_df: pd.DataFrame,
        feature_cols: List[str],
        recommendable: Optional[Collection[str]] = None
    ) -> 'HybridRecommender':
        """
        Fit both models on training data.

        Args:
            interactions_df: User-item interactions [user_id, item_id, rating]
            items_df: Item features [item_id, ...feature_cols]
            feature_cols: Columns to use for content-based filtering
            recommendable: Items that may be recommended, all if None. The others, such as
                search phrases, still shape the user's taste
        """
        self.recommendable = recommendable

        # Fit collaborative filter
        self.collaborative.fit(interactions_df)

        # Fit content-based filter
        self.content_based.fit(items_df, feature_cols)

        # Re-fitting replaces the previous history.
        self.user_history = {}
        for user_id, group in interactions_df.groupby('user_id'):
            self.user_history[user_id] = group['item_id'].tolist()

        return self

    def predict(self, user_id: str, top_n: int = 10) -> RecommendationResult:
        """
        Generate hybrid recommendations for a user.

        Args:
            user_id: User identifier
            top_n: Number of recommendations

        Returns:
            RecommendationResult with recommendations and scores
        """

        # Get content-based recommendations
        user_items = self.user_history.get(user_id, [])
        seen = set(user_items)
        # Both candidate lists can contain history, especially in small catalogs.
        limit = top_n * 2 + len(seen)
        collab_recs = self.collaborative.predict(user_id, limit, self.recommendable)
        content_recs = self.content_based.predict(user_items, limit, self.recommendable)

        # Combine scores
        combined_scores = {}

        for item_id, score in collab_recs:
            combined_scores[item_id] = self.collab_weight * score

        for item_id, score in content_recs:
            if item_id in combined_scores:
                combined_scores[item_id] += self.content_weight * score
            else:
                combined_scores[item_id] = self.content_weight * score

        for item in seen:
            combined_scores.pop(item, None)

        # Sort and get top-N
        sorted_items = sorted(combined_scores.items(), key=lambda x: x[1], reverse=True)
        top_items = sorted_items[:top_n]

        recommendations = [
            {"item_id": item_id, "destination": item_id, "score": score}
            for item_id, score in top_items
        ]
        scores = [score for _, score in top_items]

        return RecommendationResult(
            user_id=user_id,
            recommendations=recommendations,
            scores=scores,
            algorithm="hybrid"
        )

    def save(self, path: str):
        os.makedirs(path, exist_ok=True)
        joblib.dump(self, os.path.join(path, 'recommender.joblib'))

    @classmethod
    def load(cls, path: str) -> 'HybridRecommender':
        return joblib.load(os.path.join(path, 'recommender.joblib'))
