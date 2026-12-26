from typing import Literal

import re

from pydantic import BaseModel, ConfigDict, Field, field_validator


AccessibilityPreference = Literal["Front", "Lower berth", "Side lower berth"]


class PassengerRegistration(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    sample_identifier: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=80)
    journey_id: str
    seat_id: str
    boarding_stop_id: str
    destination_stop_id: str
    primary_preference: str = Field(min_length=1, max_length=40)
    secondary_preference: str | None = Field(default=None, max_length=40)
    accessibility_preference: AccessibilityPreference | None = None
    willing_to_exchange: bool = True


class PreferenceUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    primary_preference: str = Field(min_length=1, max_length=40)
    secondary_preference: str | None = Field(default=None, max_length=40)
    accessibility_preference: AccessibilityPreference | None = None
    willing_to_exchange: bool


class ExchangeRequestCreate(BaseModel):
    journey_id: str
    sender_id: str
    receiver_id: str
    requested_seat_id: str


class RequestActor(BaseModel):
    passenger_id: str


class DemoReset(BaseModel):
    confirm: bool


class AccountRegistration(BaseModel):
    full_name: str = Field(min_length=1, max_length=100)
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=12, max_length=128)

    @field_validator("full_name")
    @classmethod
    def normalize_full_name(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("Enter your full name.")
        return normalized

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", normalized):
            raise ValueError("Enter a valid email address.")
        return normalized


class AccountLogin(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", normalized):
            raise ValueError("Enter a valid email address.")
        return normalized
