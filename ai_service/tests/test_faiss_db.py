import importlib
import os
import pickle
import sys
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from services.faiss_db import (
    DB_PATH,
    MAX_L2_DISTANCE,
    _clean_extracted_text,
    _metadata_matches,
    search_verified_content,
    remove_content,
    verify_content,
)


class FakeVectorDB:
    def __init__(self, results):
        self.index = SimpleNamespace(ntotal=len(results))
        self.results = results
        self.search_args = None
        self.docstore = SimpleNamespace(_dict={str(index): document for index, (document, _) in enumerate(results)})
        self.saved_path = None

    def similarity_search_with_score(self, query, k, fetch_k):
        self.search_args = (query, k, fetch_k)
        return self.results

    def save_local(self, path):
        self.saved_path = path


def document(text, **metadata):
    return SimpleNamespace(page_content=text, metadata=metadata)


class FaissMetadataTests(unittest.TestCase):
    def test_strict_filter_requires_approval_scope_and_exact_chapter(self):
        valid = {
            "scope": "class",
            "classId": "class-a",
            "subjectId": "science",
            "verified": True,
            "chapter": "Cells"
        }
        self.assertTrue(_metadata_matches(valid, "science", "class-a", "Cells"))
        self.assertFalse(_metadata_matches({**valid, "verified": False}, "science", "class-a", "Cells"))
        self.assertFalse(_metadata_matches(valid, "science", "class-b", "Cells"))
        self.assertFalse(_metadata_matches(valid, "science", "class-a", "Motion"))

    def test_omitted_chapter_scans_all_verified_chunks_without_cross_class_leakage(self):
        results = [
            (document("cells", scope="class", classId="class-a", subjectId="science", verified=True, chapter="Cells", topic="Membrane"), 0.2),
            (document("motion", scope="class", classId="class-a", subjectId="science", verified=True, chapter="Motion", topic="Forces"), 0.4),
            (document("other class", scope="class", classId="class-b", subjectId="science", verified=True, chapter="Cells", topic="Membrane"), 0.1),
            (document("pending", scope="class", classId="class-a", subjectId="science", verified=False, chapter="Cells", topic="Membrane"), 0.1),
            (document("too far", scope="class", classId="class-a", subjectId="science", verified=True, chapter="Cells", topic="Membrane"), MAX_L2_DISTANCE + 0.01),
        ]
        vector_db = FakeVectorDB(results)

        matches = search_verified_content(vector_db, "query", "science", "class-a", "")

        self.assertEqual([item["document"].page_content for item in matches], ["cells", "motion"])
        self.assertEqual(vector_db.search_args, ("query", len(results), len(results)))

    def test_subject_scope_only_matches_the_requested_subject(self):
        metadata = {"scope": "subject", "subjectId": "science", "verified": True, "chapter": "Cells"}
        self.assertTrue(_metadata_matches(metadata, "science", "class-a"))
        self.assertFalse(_metadata_matches(metadata, "history", "class-a"))

    def test_cleaning_removes_page_numbers_and_repeated_headers(self):
        cleaned = _clean_extracted_text(
            "School Header\nPage 1 of 3\nCell membranes control transport.\n"
            "School Header\n2\nThe membrane is selectively permeable.\n"
            "School Header\n3"
        )
        self.assertNotIn("Page 1 of 3", cleaned)
        self.assertNotIn("School Header", cleaned)
        self.assertIn("Cell membranes control transport.", cleaned)
        self.assertIn("The membrane is selectively permeable.", cleaned)

    def test_verification_persists_only_the_requested_class(self):
        first = document("class a", scope="class", classId="class-a", subjectId="science", verified=False, chapter="Cells")
        second = document("class b", scope="class", classId="class-b", subjectId="science", verified=False, chapter="Cells")
        vector_db = FakeVectorDB([(first, 0), (second, 0)])

        with patch("services.faiss_db.os.path.exists", return_value=True), \
                patch("services.faiss_db.FAISS.load_local", return_value=vector_db), \
                patch("services.faiss_db.get_embeddings", return_value=None):
            updated = verify_content("class", "Cells", True, "science", "class-a")

        self.assertEqual(updated, 1)
        self.assertTrue(first.metadata["verified"])
        self.assertFalse(second.metadata["verified"])
        self.assertEqual(vector_db.saved_path, DB_PATH)

    def test_removing_last_chunk_cleans_index_directory(self):
        stored = document(
            "class a",
            subject="science",
            classId="class-a",
            chapter="Cells",
            topic="Membrane"
        )
        with tempfile.TemporaryDirectory() as temp_dir:
            index_dir = os.path.join(temp_dir, "faiss_index")
            os.makedirs(index_dir)
            with open(os.path.join(index_dir, "index.pkl"), "wb") as file:
                pickle.dump((SimpleNamespace(_dict={"id": stored}), None), file)

            with patch("services.faiss_db.DB_PATH", index_dir):
                removed = remove_content("science", "Cells", "Membrane", "class-a")

            self.assertEqual(removed, 1)
            self.assertFalse(os.path.exists(index_dir))

    def test_chat_messages_use_shared_mongodb_collection_and_schema(self):
        sys.modules.pop("db.student_db", None)
        client = MagicMock()
        database = MagicMock()
        collection = MagicMock()
        client.__getitem__.return_value = database
        database.__getitem__.return_value = collection

        with patch("pymongo.MongoClient", return_value=client) as mongo_client:
            student_db = importlib.import_module("db.student_db")
            student_db.save_message("student-1", "user", "Hello", "general")

        mongo_client.assert_called_once()
        self.assertEqual(client.__getitem__.call_args.args, ("education_portal",))
        self.assertEqual(database.__getitem__.call_args.args, ("ai_chat_history",))
        collection.create_index.assert_called_once()
        message = collection.insert_one.call_args.args[0]
        self.assertEqual(
            {key: message[key] for key in ("studentId", "role", "content", "mode")},
            {
                "studentId": "student-1",
                "role": "user",
                "content": "Hello",
                "mode": "general"
            }
        )
        self.assertIsNotNone(message["timestamp"])
        sys.modules.pop("db.student_db", None)


if __name__ == "__main__":
    unittest.main()
