from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from database import SessionLocal
from models import Rooms, RoomEquipment, Equipment
from sqlalchemy import func
from pydantic import BaseModel
from typing import Optional


class RoomCreate(BaseModel):
    name:         str
    capacity:     int
    type:         str
    building:     Optional[str] = None
    floor:        Optional[int] = None
    equipment_ids: list[int] = []


class RoomUpdate(BaseModel):
    name:          Optional[str] = None
    capacity:      Optional[int] = None
    type:          Optional[str] = None
    building:      Optional[str] = None
    floor:         Optional[int] = None
    equipment_ids: Optional[list[int]] = None


class RoomResponse(BaseModel):
    id:           int
    name:         str
    capacity:     int
    type:         str
    building:     Optional[str] = None
    floor:        Optional[int] = None
    equipment:    list[str]
    equipmentIds: list[int]


router = APIRouter()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _sync_equipment(room_id: int, equipment_ids: list[int], db: Session):
    db.query(RoomEquipment).filter(RoomEquipment.room_id == room_id).delete()
    db.flush()
    for eq_id in equipment_ids:
        db.add(RoomEquipment(room_id=room_id, equipment_id=eq_id))


def _build_response(room_id: int, db: Session) -> RoomResponse:
    row = db.query(Rooms).filter(Rooms.id == room_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Room not found")
    eq_rows = (
        db.query(RoomEquipment.equipment_id, Equipment.name)
        .join(Equipment, RoomEquipment.equipment_id == Equipment.id)
        .filter(RoomEquipment.room_id == room_id)
        .all()
    )
    return RoomResponse(
        id=row.id,
        name=row.name,
        capacity=row.capacity,
        type=row.type,
        building=row.building,
        floor=row.floor,
        equipment=[r.name for r in eq_rows],
        equipmentIds=[r.equipment_id for r in eq_rows],
    )


@router.get("/rooms/", response_model=list[RoomResponse])
def read_rooms(type: Optional[str] = None, db: Session = Depends(get_db)):
    query = db.query(Rooms.id)
    if type:
        query = query.filter(Rooms.type == type)
    ids = [r.id for r in query.all()]
    return [_build_response(rid, db) for rid in ids]


@router.get("/rooms/{room_id}", response_model=RoomResponse)
def read_room(room_id: int, db: Session = Depends(get_db)):
    return _build_response(room_id, db)


@router.post("/rooms/", response_model=RoomResponse)
def create_room(room: RoomCreate, db: Session = Depends(get_db)):
    db_room = Rooms(
        name     = room.name,
        capacity = room.capacity,
        type     = room.type,
        building = room.building,
        floor    = room.floor,
    )
    db.add(db_room)
    db.commit()
    db.refresh(db_room)
    _sync_equipment(db_room.id, room.equipment_ids, db)
    db.commit()
    return _build_response(db_room.id, db)


@router.put("/rooms/{room_id}", response_model=RoomResponse)
def update_room(room_id: int, room: RoomUpdate, db: Session = Depends(get_db)):
    db_room = db.query(Rooms).filter(Rooms.id == room_id).first()
    if db_room is None:
        raise HTTPException(status_code=404, detail="Room not found")
    if room.name     is not None: db_room.name     = room.name
    if room.capacity is not None: db_room.capacity = room.capacity
    if room.type     is not None: db_room.type     = room.type
    if room.building is not None: db_room.building = room.building
    if room.floor    is not None: db_room.floor    = room.floor
    if room.equipment_ids is not None:
        _sync_equipment(room_id, room.equipment_ids, db)
    db.commit()
    return _build_response(room_id, db)


@router.delete("/rooms/{room_id}")
def delete_room(room_id: int, db: Session = Depends(get_db)):
    db_room = db.query(Rooms).filter(Rooms.id == room_id).first()
    if db_room is None:
        raise HTTPException(status_code=404, detail="Room not found")

    _sync_equipment(room_id, [], db)          # removes all equipment links
    # Handle schedule – if not nullable, delete or move to virtual room
    db.delete(db_room)
    db.commit()
    return {"message": "Room deleted"}