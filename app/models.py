from typing import Literal

from pydantic import AliasChoices, BaseModel, ConfigDict, Field


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, strict=True)


class Point(Model):
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)


class Actors(Model):
    riders: int = Field(ge=0, le=500)
    restaurants: int = Field(ge=0, le=500)
    customers: int = Field(ge=0, le=500)
    near: Point
    rider_capacity: int = Field(default=2, ge=1, le=10)


class Item(Model):
    name: str = Field(min_length=1, max_length=100)
    quantity: int = Field(ge=1, le=100)
    price: int = Field(ge=0, le=10000000)


class Order(Model):
    restaurant_id: str = Field(min_length=1, max_length=64)
    total: int | None = Field(default=None, gt=0, le=1000000000)
    items: list[Item] = Field(default_factory=list, max_length=100)
    delivery_location: Point | None = Field(
        default=None,
        validation_alias=AliasChoices(
            "delivery_location", "dropoff", "delivery_address"
        ),
    )


class Status(Model):
    status: Literal[
        "PLACED", "ACCEPTED", "READY", "PICKED_UP", "DELIVERED", "CANCELLED"
    ]


class Data(Model):
    order_id: str
    amount: int = Field(gt=0)


class Payment(Model):
    id: str = Field(min_length=1, max_length=150)
    type: Literal["payment.succeeded"]
    data: Data


class Question(Model):
    order_id: str
    question: str = Field(
        min_length=1,
        max_length=500,
        validation_alias=AliasChoices("question", "message"),
    )
