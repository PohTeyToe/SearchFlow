from pathlib import Path
import os
import sys
import subprocess
from tempfile import TemporaryDirectory
from scripts.check_warehouse import PROJECT, seed

sys.path.insert(0,str(Path("ml_engine").resolve()))
from src.training.train_recommender import (
    HybridRecommender, load_interaction_data, generate_item_features, split_interactions, evaluate_ranking, popularity_baseline
)
with TemporaryDirectory() as tmp:
    seed(Path(tmp))
    db = str(Path(tmp)/'searchflow.duckdb')
    env = dict(os.environ, DUCKDB_PATH=db)
    for command in ('deps','run'):
        subprocess.run(['dbt',command,'--profiles-dir','.'],cwd=PROJECT,env=env,check=True)
    df = load_interaction_data(db)
    train,test = split_interactions(df)
    items=sorted(train.item_id.unique())
    features=generate_item_features(items)
    factors=min(50,max(1,min(len(items),train.user_id.nunique())-1))
    model=HybridRecommender(n_factors=factors).fit(train,features,list(features.columns[1:]))
    print("REVIEW", len(df),len(items),len(test),evaluate_ranking(model,test),popularity_baseline(train,test))
