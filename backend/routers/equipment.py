from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from pydantic import BaseModel
from database import SessionLocal
from models import Equipment

router = APIRouter()

# ---------- Pydantic schemas ----------
class EquipmentCreate(BaseModel):
    name: str

class EquipmentUpdate(BaseModel):
    name: str

class EquipmentOut(BaseModel):
    id: int
    name: str

    class Config:
        orm_mode = True

# ---------- Dependency ----------
def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

# ---------- GET all ----------
@router.get("/equipment/", response_model=list[EquipmentOut])
def read_equipment(db: Session = Depends(get_db)):
    return db.query(Equipment).all()

# ---------- POST create ----------
@router.post("/equipment/", response_model=EquipmentOut, status_code=201)
def create_equipment(payload: EquipmentCreate, db: Session = Depends(get_db)):
    eq = Equipment(name=payload.name)
    db.add(eq)
    db.commit()
    db.refresh(eq)
    return eq

# ---------- PUT update ----------
@router.put("/equipment/{equipment_id}", response_model=EquipmentOut)
def update_equipment(equipment_id: int, payload: EquipmentUpdate, db: Session = Depends(get_db)):
    eq = db.query(Equipment).filter(Equipment.id == equipment_id).first()
    if not eq:
        raise HTTPException(status_code=404, detail="Equipment not found")
    eq.name = payload.name
    db.commit()
    db.refresh(eq)
    return eq

# ---------- DELETE ----------
@router.delete("/equipment/{equipment_id}")
def delete_equipment(equipment_id: int, db: Session = Depends(get_db)):
    eq = db.query(Equipment).filter(Equipment.id == equipment_id).first()
    if not eq:
        raise HTTPException(status_code=404, detail="Equipment not found")
    db.delete(eq)
    db.commit()
    return {"ok": True}