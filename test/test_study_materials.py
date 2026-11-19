import importlib.util
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

HERE=Path(__file__).resolve().parents[1]
tool_value=os.environ.get("SMZ_STUDY_TOOL_DIR")
if not tool_value:
    local_config=HERE/"study.local.json"
    if local_config.is_file():
        tool_value=json.loads(local_config.read_text(encoding="utf-8")).get("materialToolDir")
TOOL=(HERE/Path(tool_value)).resolve() if tool_value else None
if TOOL:
    sys.path.insert(0,str(TOOL))
    from study_library import Library
    import pymupdf
    spec=importlib.util.spec_from_file_location("teacher_study_materials",HERE/"study-materials.py")
    bridge=importlib.util.module_from_spec(spec);spec.loader.exec_module(bridge)

@unittest.skipUnless(TOOL,"教材整合测试未配置：请设置SMZ_STUDY_TOOL_DIR或study.local.json的materialToolDir")
class MaterialBridgeTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory(prefix="teacher-study-material-test-")
        self.root=Path(self.temp.name);self.material=self.root/"materials";self.material.mkdir()
        self.library=Library(self.material)
        self.books=[]
        for label in ["Book-A-seventh","Book-B-other"]:
            file=self.root/(label+".pdf")
            doc=pymupdf.open()
            for page in range(4):
                target=doc.new_page();target.insert_text((40,50),label+" selected PDF page "+str(page+1)+" contains enough native source text for teaching.")
            doc.save(file);doc.close()
            self.books.append(self.library.import_pdf(file))
        self.config={"materialToolDir":str(TOOL),"materialRoot":str(self.material)}
    def tearDown(self):
        self.temp.cleanup()
    def call(self,action="preview",book=0,**values):
        request={"bookId":self.books[book]["id"],"page":1,"end":1}|values
        return bridge.run({"action":action,"config":self.config,"request":request})
    def test_native_text_and_book_identity_do_not_change_reading_registry(self):
        before=(self.material/"library.json").read_bytes()
        first=self.call();second=self.call(book=1)
        self.assertIn("Book-A-seventh",first["source"]["pages"][0]["text"])
        self.assertNotIn("Book-B-other",first["source"]["pages"][0]["text"])
        self.assertIn("Book-B-other",second["source"]["pages"][0]["text"])
        self.assertEqual(before,(self.material/"library.json").read_bytes())
        self.assertFalse(list(self.material.glob("books/*/tutoring.json")))
    def test_page_limit_and_ids_and_stale_signature_rejected(self):
        for values in [{"page":1,"end":4},{"page":0},{"page":1.5},{"nodeIndex":50},{"bookId":"../other"}]:
            with self.assertRaises(ValueError):self.call(**values)
        source=Path(self.books[0]["source"]);source.write_bytes(source.read_bytes()+b"\n")
        with self.assertRaisesRegex(ValueError,"改变"):self.call()
    def test_book_page_mode_calibration_and_stale_mapping_checks(self):
        book=self.books[1]
        catalog=bridge.run({"action":"catalog","config":self.config})
        view=next(item for item in catalog["books"] if item["id"]==book["id"])
        self.assertIsNone(view["offset"])
        self.assertIsNone(view["bookPage"])
        with self.assertRaisesRegex(ValueError,"校准"):
            bridge.run({"action":"preview","config":self.config,"request":{"bookId":book["id"],"pageMode":"book","page":1,"end":1}})
        calibrated=bridge.run({"action":"calibrate","config":self.config,"request":{"bookId":book["id"],"pdfPage":3,"bookPage":1}})
        self.assertEqual(calibrated["book"]["offset"],2)
        self.assertEqual(calibrated["book"]["offsetSource"],"user")
        result=bridge.run({"action":"preview","config":self.config,"request":{"bookId":book["id"],"pageMode":"book","page":1,"end":2}})
        self.assertEqual([page["page"] for page in result["source"]["pages"]],[3,4])
        self.assertEqual([page["bookPage"] for page in result["source"]["pages"]],[1,2])
        self.assertEqual(result["source"]["selection"]["bookPage"],1)
        validated=bridge.run({"action":"validate","config":self.config,"request":{"bookId":book["id"],"pageMode":"book","page":1,"end":2}})
        self.assertEqual((validated["page"],validated["end"],validated["bookPage"],validated["bookEnd"],validated["offset"]),(3,4,1,2,2))
        with self.assertRaisesRegex(ValueError,"映射已改变"):
            bridge.run({"action":"preview","config":self.config,"request":{"bookId":book["id"],"pageMode":"book","page":1,"end":1,"expectedOffset":1}})
        with self.assertRaisesRegex(ValueError,"正整数"):
            bridge.run({"action":"calibrate","config":self.config,"request":{"bookId":book["id"],"pdfPage":3,"bookPage":0}})
        with self.assertRaisesRegex(ValueError,"页码|范围"):
            bridge.run({"action":"validate","config":self.config,"request":{"bookId":book["id"],"pageMode":"book","page":3,"end":3}})
    def test_reviewed_formula_requires_exact_book_signature(self):
        book=self.books[0];folder=self.library.folder(book["id"])
        valid={"source":book["source"],"sourceSignature":book["signature"],"page":1,"provenance":"ai-reviewed",
               "formulas":[{"id":"sample","title":"Synthetic equation","latex":"x+y=1","rect":[0.1,0.1,0.5,0.2]}]}
        (folder/"reviewed-1.json").write_text(json.dumps(valid),encoding="utf-8")
        self.assertEqual(len(self.call()["source"]["pages"][0]["formulas"]),1)
        valid["source"]=self.books[1]["source"]
        (folder/"reviewed-1.json").write_text(json.dumps(valid),encoding="utf-8")
        self.assertEqual(self.call()["source"]["pages"][0]["formulas"],[])
    def test_overlong_formula_is_omitted_with_warning_instead_of_corrupted_by_truncation(self):
        book=self.books[0];folder=self.library.folder(book["id"])
        value={"source":book["source"],"sourceSignature":book["signature"],"page":1,"provenance":"ai-reviewed",
               "formulas":[{"id":"long","latex":"x"*1801,"rect":[0.1,0.1,0.5,0.2]}]}
        (folder/"reviewed-1.json").write_text(json.dumps(value),encoding="utf-8")
        result=self.call()
        self.assertEqual(result["source"]["pages"][0]["formulas"],[])
        self.assertTrue(any("未截断" in item for item in result["warnings"]))
    def test_existing_ai_candidate_reused_only_with_current_ocr_stamp_without_model_calls(self):
        self.call();book=self.books[0];folder=self.library.folder(book["id"]);local=folder/"local-1.json";stat=local.stat()
        value={"version":3,"source":book["source"],"sourceSignature":book["signature"],"page":1,
               "provenance":"model-preprocessed-unverified","model":"synthetic-cached","ocrStamps":[[1,stat.st_size,stat.st_mtime_ns]],
               "sections":[{"title":"候选标题","text":"这是已有整理正文线索","rect":[0.1,0.1,0.9,0.8],"uncertain":["一个条件待核"]}]}
        (folder/"prepared-1.json").write_text(json.dumps(value),encoding="utf-8")
        with patch.object(bridge.subprocess,"run",side_effect=AssertionError("No CLI should run for cached text")):
            result=self.call()
        self.assertIn("AI整理候选",result["source"]["pages"][0]["textSource"])
        self.assertIn("条件待核",result["source"]["pages"][0]["text"])
        value["sourceSignature"]=[0,0];(folder/"prepared-1.json").write_text(json.dumps(value),encoding="utf-8")
        self.assertNotIn("已有整理",self.call()["source"]["pages"][0]["text"])
    def test_missing_local_ocr_returns_image_and_explicit_warning_without_guessing(self):
        pdf=self.root/"blank.pdf";doc=pymupdf.open();doc.new_page();doc.save(pdf);doc.close()
        book=self.library.import_pdf(pdf)
        with patch.dict(os.environ,{"SMZ_OCR_PYTHON":str(self.root/"missing-python")}):
            result=bridge.run({"action":"preview","config":self.config,"request":{"bookId":book["id"],"page":1,"end":1}})
        self.assertFalse(result["source"]["pages"][0]["ready"])
        self.assertTrue(Path(result["source"]["pages"][0]["imagePath"]).is_file())
        self.assertTrue(result["warnings"])

if __name__=="__main__":
    unittest.main()
