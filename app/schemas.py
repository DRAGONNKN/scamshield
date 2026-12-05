"""Validated data shapes returned by the API."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

ScamType = Literal[
    "digital_arrest",
    "kyc_bank",
    "courier_parcel",
    "job_investment",
    "voice_clone_relative",
    "fake_website_ad",
    "lottery_prize",
    "other_scam",
    "not_a_scam",
]

ScriptStage = Literal[
    "none",
    "approach",
    "trust_building",
    "fear_and_pressure",
    "isolation_secrecy",
    "money_or_data_request",
]


class VoiceSignals(BaseModel):
    synthetic_voice_likelihood: int = Field(0, ge=0, le=100)
    observations: list[str] = Field(default_factory=list, max_length=6)


class Analysis(BaseModel):
    risk_score: int = Field(..., ge=0, le=100)
    scam_type: ScamType = "other_scam"
    script_stage: ScriptStage = "none"
    red_flags: list[str] = Field(default_factory=list, max_length=6)
    summary: str = Field("", max_length=400)
    transcript: str = Field("", max_length=20_000)
    voice_signals: VoiceSignals = Field(default_factory=VoiceSignals)


class AnalyzeResponse(BaseModel):
    source: Literal["ai"] = "ai"
    analysis: Analysis


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    ai_enabled: bool
