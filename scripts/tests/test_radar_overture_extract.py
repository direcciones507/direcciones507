"""Offline smoke tests for Radar Overture extraction."""
import runpy
import unittest
from pathlib import Path

mod=runpy.run_path(str(Path(__file__).resolve().parents[1] / "radar-overture-extract.py"))
request=mod["validated_request"]
extract=mod["extract"]
REQ={"requestId":"aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee","country":"PA","province":"Veraguas","district":"Santiago","sector":"Centro","bbox":[-81.02,8.07,-80.92,8.14],"quantity":100,"categories":["restaurant","bar","fonda","nightclub","cafe"]}
def f(i,name="Restaurante Ejemplo",kind="restaurant",score=.91,lon=-80.97,status=None):
 return {"type":"Feature","properties":{"id":f"11111111-2222-4333-8444-{i:012x}","names":{"primary":name},"taxonomy":{"primary":kind},"confidence":score,"operating_status":status,"addresses":[{"country":"PA"}]},"geometry":{"type":"Point","coordinates":[lon,8.1]}}
class Tests(unittest.TestCase):
 def test_safe_staging_shape(self):
  output=extract(request(REQ),{"type":"FeatureCollection","features":[f(1)]})
  self.assertEqual(output["found"],1)
  self.assertEqual(output["published"],0)
  self.assertFalse(output["candidates"][0]["publishable"])
  self.assertEqual(output["candidates"][0]["source"],"Overture Maps")
 def test_filters(self):
  data={"type":"FeatureCollection","features":[f(1),f(1),f(2,name="Residencial A"),f(3,name="Cerrado Bar",kind="bar",status="permanently_closed"),f(4,lon=-81.8),f(5,score=.2),f(6,name="Barbería del Centro",kind="beauty_salon")]}
  self.assertEqual(extract(request(REQ),data)["found"],1)
 def test_more_than_100(self):
  req=request({**REQ,"quantity":200})
  data={"type":"FeatureCollection","features":[f(i) for i in range(150)]}
  self.assertEqual(len(extract(req,data)["candidates"]),150)
 def test_invalid_requests_fail(self):
  for bad in [{**REQ,"country":"CO"},{**REQ,"quantity":5000},{**REQ,"bbox":[-90,0,90,20]},{**REQ,"categories":["shop"]}]:
   with self.assertRaises(ValueError):request(bad)
if __name__=="__main__":unittest.main()
