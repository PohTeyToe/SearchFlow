import os
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import duckdb

from scripts.check_warehouse import PROJECT, seed

sys.path.insert(0, str(Path("ml_engine").resolve()))
from src.training.train_recommender import (
    HybridRecommender,
    evaluate_ranking,
    generate_item_features,
    load_interaction_data,
    popularity_baseline,
    split_interactions,
)

with TemporaryDirectory() as tmp:
    seed(Path(tmp))
    db = str(Path(tmp) / 'searchflow.duckdb')
    env = dict(os.environ, DUCKDB_PATH=db)
    for command in ('deps', 'run', 'test'):
        subprocess.run(['dbt', command, '--profiles-dir', '.'], cwd=PROJECT, env=env, check=True)
    with duckdb.connect(db) as conn:
        repeat = conn.execute("""
            SELECT total_searches, total_clicks, total_conversions, conversion_rate, search_to_conversion_rate
            FROM main_analytics.fct_search_funnel WHERE utm_campaign='repeat-booking-fixture'
        """).fetchall()
        print("REPEAT", repeat)
        assert repeat == [(1, 1, 2, 1.0, 1.0)]
    df = load_interaction_data(db)
    train, test = split_interactions(df)
    items = sorted(train.item_id.unique())
    features = generate_item_features(items)
    factors = min(50, max(1, min(len(items), train.user_id.nunique())-1))
    model = HybridRecommender(n_factors=factors).fit(train, features, list(features.columns[1:]))
    print("REVIEW", len(df), len(items), len(test), evaluate_ranking(model, test), popularity_baseline(train, test))
