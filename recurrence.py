"""Récurrences : détection, fréquence, coût annuel, hausses, prochains prélèvements."""
from __future__ import annotations

import numpy as np
import pandas as pd

import config

# (écart médian maximum en jours, libellé, occurrences par an)
_FREQUENCIES = [
    (10, "Hebdomadaire", 52),
    (45, "Mensuelle", 12),
    (75, "Bimestrielle", 6),
    (135, "Trimestrielle", 4),
    (240, "Semestrielle", 2),
    (10**6, "Annuelle", 1),
]
_EPS = 0.005  # moins d'un centime : égalité de montants


def estimate_frequency(median_gap_days: float) -> tuple[str, int]:
    """Fréquence estimée (libellé, occurrences/an) d'après l'écart médian en jours."""
    for limit, label, per_year in _FREQUENCIES:
        if median_gap_days <= limit:
            return label, per_year
    return _FREQUENCIES[-1][1], _FREQUENCIES[-1][2]


def reference_amount(amounts: pd.Series) -> float:
    """Montant de référence robuste aux valeurs aberrantes : mode (s'il est majoritaire) sinon médiane."""
    if amounts.empty:
        return 0.0
    rounded = amounts.round(2)
    counts = rounded.value_counts()
    if counts.iloc[0] >= 2 and (len(counts) == 1 or counts.iloc[0] > counts.iloc[1]):
        return float(counts.index[0])
    return round(float(rounded.median()), 2)


def assign_clusters(df: pd.DataFrame, tol_pct: float) -> pd.Series:
    """Regroupe les opérations de même libellé normalisé et de montant (quasi) identique."""
    tol = tol_pct / 100.0
    s = df[["norm", "amount"]].sort_values(["norm", "amount"], kind="stable")
    prev_amount = s["amount"].shift()
    new_cluster = (s["norm"] != s["norm"].shift()) | (
        s["amount"] - prev_amount > prev_amount * tol + _EPS
    )
    return new_cluster.cumsum().reindex(df.index)


def tag_recurring(
    df: pd.DataFrame,
    tol_pct: float = config.DEFAULT_AMOUNT_TOLERANCE_PCT,
    flags: dict[str, bool] | None = None,
) -> pd.DataFrame:
    """Ajoute `cluster`, `recurrent`, `manual`, `type` et `nature` (à calculer sur toutes les données).

    `flags` : marquages manuels par libellé normalisé. True force « récurrent » (toutes les
    opérations du libellé forment alors un seul abonnement, quel que soit le montant) ;
    False force « ponctuel ».
    """
    df = df.copy()
    if df.empty:
        for col, dtype in (("cluster", int), ("recurrent", bool), ("manual", bool), ("type", str), ("nature", str)):
            df[col] = pd.Series(dtype=dtype)
        return df
    df["cluster"] = assign_clusters(df, tol_pct)
    months = df.groupby("cluster")["month"].transform("nunique")
    flag_norm = df["norm"].map(flags or {})
    if "tx_id" in df and flags:
        flag_tx = df["tx_id"].map(flags)
        flag = flag_tx.where(flag_tx.notna(), flag_norm)
    else:
        flag = flag_norm
    forced_yes, forced_no = flag.eq(True), flag.eq(False)
    is_savings = (df["category"] == config.SAVINGS_CATEGORY) if "category" in df else False
    df["manual"] = flag.notna()
    df["recurrent"] = ((months >= config.MIN_RECURRENCE_MONTHS) & ~forced_no & ~is_savings) | forced_yes
    if forced_yes.any():
        codes = df.loc[forced_yes, "norm"].astype("category").cat.codes.astype("int64")
        df.loc[forced_yes, "cluster"] = df["cluster"].max() + 1 + codes
    df["type"] = np.where(df["recurrent"], config.RECURRING_LABEL, config.ONESHOT_LABEL)
    fixed = df["recurrent"] | (df["category"] == config.HOUSING_CATEGORY)
    df["nature"] = np.where(fixed, config.FIXED_LABEL, config.VARIABLE_LABEL)
    return df


def apply_flag_choice(flags: dict[str, bool], norm: str, choice: str) -> dict[str, bool]:
    """Nouvelle table de marquages après le choix de l'utilisateur pour un libellé."""
    new = dict(flags)
    if choice == config.RECURRING_LABEL:
        new[norm] = True
    elif choice == config.ONESHOT_LABEL:
        new[norm] = False
    else:
        new.pop(norm, None)
    return new


_TABLE_COLUMNS = [
    "cluster", "norm", "Libellé", "Catégorie", "Montant", "Fréquence", "Occurrences",
    "Première date", "Dernière date", "Écart médian (j)", "Coût annuel", "Actif", "Origine",
]


def subscriptions_table(df: pd.DataFrame) -> pd.DataFrame:
    """Table des abonnements et prélèvements réguliers (un par groupe récurrent).

    `Actif` : dernière occurrence assez récente par rapport à la fin des données
    (un abonnement résilié ou dont le montant a changé n'est plus actif).
    `Origine` : « Manuel » si marqué à la main ; le montant de référence utilise le mode
    ou la médiane pour ne jamais être biaisé par une opération exceptionnelle.
    """
    rec = df[df["recurrent"]].sort_values("date", kind="stable")
    if rec.empty:
        return pd.DataFrame(columns=_TABLE_COLUMNS)
    grp = rec.groupby("cluster")
    table = grp.agg(
        norm=("norm", "first"),
        Libellé=("label", "last"),
        Catégorie=("category", "last"),
        Montant=("amount", reference_amount),
        Occurrences=("amount", "size"),
        manual=("manual", "any"),
        **{"Première date": ("date", "min"), "Dernière date": ("date", "max")},
    )
    table["Origine"] = np.where(table["manual"], "Manuel", "Détecté")
    uniq = rec.drop_duplicates(["cluster", "date"])
    gaps = uniq.groupby("cluster")["date"].diff().dt.days
    median_gap = gaps.groupby(uniq["cluster"]).median().reindex(table.index).fillna(30)
    table["Écart médian (j)"] = median_gap
    freq = median_gap.map(estimate_frequency)
    table["Fréquence"] = freq.map(lambda t: t[0])
    table["Coût annuel"] = table["Montant"] * freq.map(lambda t: t[1])
    table["Actif"] = (df["date"].max() - table["Dernière date"]).dt.days <= median_gap * 1.5 + 5
    table = table.reset_index()
    return table[_TABLE_COLUMNS].sort_values("Coût annuel", ascending=False).reset_index(drop=True)


def price_increases(df: pd.DataFrame, tol_pct: float = 0.0) -> pd.DataFrame:
    """Hausses de montant : même libellé normalisé dont le montant le plus récent dépasse le précédent.

    Seuls les libellés majoritairement récurrents sont analysés, et l'ancien montant
    doit lui-même être récurrent (évite les faux positifs sur les achats variables).
    """
    cols = ["Libellé", "Ancien montant", "Nouveau montant", "Hausse (%)", "Date"]
    rec_norms = df.loc[df["recurrent"] & ~df["manual"], "norm"].unique()
    if len(rec_norms) == 0:
        return pd.DataFrame(columns=cols)
    ops = df[df["norm"].isin(rec_norms)].sort_values(["norm", "date"], kind="stable").copy()
    tol = tol_pct / 100.0
    prev = ops.groupby("norm")["amount"].shift()
    changed = (ops["norm"] != ops["norm"].shift()) | (
        (ops["amount"] - prev).abs() > prev * tol + _EPS
    )
    ops["seg"] = changed.cumsum()
    segs = ops.groupby("seg").agg(
        norm=("norm", "first"), amount=("amount", "last"), date=("date", "last"),
        label=("label", "last"), rec=("recurrent", "any"),
    )
    share = ops.groupby("norm")["recurrent"].mean()
    last2 = segs.groupby("norm").tail(2)
    pairs = last2.groupby("norm").agg(
        n=("amount", "size"), old=("amount", "first"), new=("amount", "last"),
        old_rec=("rec", "first"), date=("date", "last"), label=("label", "last"),
    )
    pairs["share"] = share.reindex(pairs.index)
    ok = (
        (pairs["n"] == 2) & pairs["old_rec"] & (pairs["share"] >= 0.5)
        & (pairs["new"] > pairs["old"] * (1 + tol) + _EPS)
    )
    out = pairs[ok]
    if out.empty:
        return pd.DataFrame(columns=cols)
    res = pd.DataFrame(
        {
            "Libellé": out["label"],
            "Ancien montant": out["old"],
            "Nouveau montant": out["new"],
            "Hausse (%)": (out["new"] / out["old"] - 1) * 100,
            "Date": out["date"],
        }
    )
    return res.sort_values("Hausse (%)", ascending=False).reset_index(drop=True)


def upcoming_debits(
    table: pd.DataFrame, ref_date: pd.Timestamp, horizon_days: int = config.UPCOMING_DAYS
) -> pd.DataFrame:
    """Prochains prélèvements estimés (dernière date + écart médian) sur l'horizon donné.

    Seuls les abonnements encore actifs (dernière occurrence récente) sont retenus.
    """
    cols = ["Libellé", "Fréquence", "Montant", "Prochaine date", "Occurrences prévues", "Total attendu"]
    if table.empty:
        return pd.DataFrame(columns=cols)
    gap = table["Écart médian (j)"].clip(lower=1)
    last = table["Dernière date"]
    active = table["Actif"]
    nxt = last + pd.to_timedelta(gap.round(), unit="D")
    end = ref_date + pd.Timedelta(days=horizon_days)
    start = nxt.where(nxt >= ref_date, ref_date)
    n_occ = np.floor((end - start).dt.days / gap).astype(int) + 1
    n_occ = n_occ.where(start <= end, 0)
    res = pd.DataFrame(
        {
            "Libellé": table["Libellé"],
            "Fréquence": table["Fréquence"],
            "Montant": table["Montant"],
            "Prochaine date": nxt,
            "Occurrences prévues": n_occ,
            "Total attendu": table["Montant"] * n_occ,
        }
    )
    res = res[active & (res["Occurrences prévues"] > 0)]
    return res.sort_values("Prochaine date").reset_index(drop=True)


def enrich_subscriptions(
    subs: pd.DataFrame, exp_all: pd.DataFrame, ref_month: str, tol_pct: float = 0.0
) -> pd.DataFrame:
    """Enrichit `subs` avec `Sous-catégorie`, `Jour habituel`, `Prochaine date`, `Statut du mois`,
    `Évolution` et les informations d'échéancier pour le mois `ref_month`.
    """
    if subs.empty:
        return subs.copy()

    out = subs.copy()
    gap = out["Écart médian (j)"].clip(lower=1)
    out["Prochaine date"] = out["Dernière date"] + pd.to_timedelta(gap.round(), unit="D")

    rec_ops = exp_all[exp_all["recurrent"]].sort_values("date", kind="stable")
    if "subcategory" in rec_ops:
        sub_by_cluster = rec_ops.groupby("cluster")["subcategory"].last()
        out["Sous-catégorie"] = out["cluster"].map(sub_by_cluster).fillna("").replace("", config.NO_SUBCATEGORY)
    else:
        out["Sous-catégorie"] = config.NO_SUBCATEGORY

    day_median = rec_ops.groupby("cluster")["date"].apply(lambda s: int(round(s.dt.day.median())))
    usual_days = out["cluster"].map(day_median).fillna(out["Dernière date"].dt.day).astype(int).clip(1, 31)
    out["jour_num"] = usual_days
    out["Jour habituel"] = [f"Le 1er" if d == 1 else f"Vers le {d:02d}" for d in usual_days]

    inc_df = price_increases(exp_all, tol_pct)
    inc_by_label = dict(zip(inc_df["Libellé"], inc_df["Hausse (%)"])) if not inc_df.empty else {}
    out["Évolution"] = [
        f"↗ +{inc_by_label[lbl]:.1f} %" if lbl in inc_by_label else "Stable"
        for lbl in out["Libellé"]
    ]

    if not ref_month:
        ref_month = str(exp_all["month"].max())
    month_start = pd.Timestamp(f"{ref_month}-01")
    days_in_month = (month_start + pd.offsets.MonthEnd(0)).day
    month_ops = rec_ops[rec_ops["month"] == ref_month]
    paid_by_cluster = month_ops.groupby("cluster")["date"].max()
    paid_by_norm = month_ops.groupby("norm")["date"].max()

    statuses = []
    cal_days = []
    cal_states = []
    for _, r in out.iterrows():
        paid_dt = paid_by_cluster.get(r["cluster"], pd.NaT)
        if pd.isna(paid_dt) and r["Actif"]:
            paid_dt = paid_by_norm.get(r["norm"], pd.NaT)

        if pd.notna(paid_dt):
            statuses.append(f"✅ Prélevé ({paid_dt:%d/%m})")
            cal_days.append(int(paid_dt.day))
            cal_states.append("Prélevé")
        elif not r["Actif"]:
            statuses.append("⏸️ Terminé")
            cal_days.append(None)
            cal_states.append("Inactif")
        else:
            nxt = pd.Timestamp(r["Prochaine date"])
            nxt_month = nxt.strftime("%Y-%m")
            if r["Fréquence"] in ("Mensuelle", "Hebdomadaire") or nxt_month == ref_month:
                exp_d = min(int(r["jour_num"]), days_in_month)
                statuses.append(f"⏳ Attendu vers le {exp_d:02d}/{month_start:%m}")
                cal_days.append(exp_d)
                cal_states.append("À venir")
            else:
                statuses.append(f"📅 Prochain : {nxt:%d/%m/%Y}")
                cal_days.append(None)
                cal_states.append("Autre mois")

    out["Statut du mois"] = statuses
    out["cal_day"] = cal_days
    out["cal_state"] = cal_states
    return out

