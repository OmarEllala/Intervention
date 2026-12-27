import json
import os
import threading
import unittest
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from io import BytesIO
from urllib.error import HTTPError
from unittest.mock import patch

from server import (
    AIConfigurationError,
    AIProviderError,
    BeamHandler,
    InvalidRequest,
    extract_assessment,
    extract_lesson_chat,
    extract_lesson_plan,
    generate_assessment,
    generate_lesson_chat,
    generate_lesson_plan,
    generate_speech,
    STANDARDS,
    validate_lesson_chat_request,
    validate_lesson_request,
    validate_request,
    validate_speech_request,
)


def valid_request():
    return validate_request(
        {"gradeId": "8", "standardIds": ["8.EE.7", "8.F.4"]}
    )


def valid_lesson_request(status="not started"):
    return validate_lesson_request(
        {
            "gradeId": "K",
            "standardId": "K.CC.5",
            "status": status,
            "durationMinutes": 30,
        }
    )


def valid_lesson_chat_payload():
    return {
        "gradeId": "K",
        "standardId": "K.CC.5",
        "status": "needs work",
        "durationMinutes": 30,
        "lessonContext": {
            "title": "Count and compose groups",
            "objective": "Count groups and explain the total.",
            "lessonSteps": [
                {
                    "phase": "Warm-up",
                    "minutes": 5,
                    "teacherActions": "Show a small group of counters.",
                    "studentActions": "Count each counter aloud.",
                },
                {
                    "phase": "Model",
                    "minutes": 10,
                    "teacherActions": "Model organizing counters.",
                    "studentActions": "Describe how the model helps.",
                },
                {
                    "phase": "Guided practice",
                    "minutes": 10,
                    "teacherActions": "Present a new group and model a strategy.",
                    "studentActions": "Use counters to find the total.",
                },
                {
                    "phase": "Independent practice",
                    "minutes": 5,
                    "teacherActions": "Ask for an independent count.",
                    "studentActions": "Write the total and explain the count.",
                },
            ],
        },
        "messages": [
            {"role": "user", "content": "How can I make guided practice more visual?"},
        ],
    }


class SpeechTests(unittest.TestCase):
    def test_validates_nonempty_bounded_question_text(self):
        self.assertEqual(validate_speech_request({"text": "  What is 2 + 2?  "}), "What is 2 + 2?")

        for payload in ({}, {"text": " "}, {"text": "x" * 2_001}, {"text": 4}):
            with self.subTest(payload=payload):
                with self.assertRaises(InvalidRequest):
                    validate_speech_request(payload)

    def test_sends_question_to_configured_elevenlabs_voice(self):
        class FakeResponse:
            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

            def read(self, _limit):
                return b"fake-mp3-audio"

        with patch.dict(
            os.environ,
            {
                "ELEVENLABS_API_KEY": "sk_test-key",
                "ELEVENLABS_VOICE_ID": "voice_123",
                "ELEVENLABS_MODEL_ID": "eleven_multilingual_v2",
            },
            clear=False,
        ):
            with patch("server.urlopen", return_value=FakeResponse()) as mock_urlopen:
                audio = generate_speech("What is 2 + 2?")

        self.assertEqual(audio, b"fake-mp3-audio")
        request = mock_urlopen.call_args.args[0]
        self.assertEqual(
            request.full_url,
            "https://api.elevenlabs.io/v1/text-to-speech/voice_123?output_format=mp3_44100_128",
        )
        self.assertEqual(request.get_header("Xi-api-key"), "sk_test-key")
        self.assertEqual(
            json.loads(request.data.decode("utf-8")),
            {"text": "What is 2 + 2?", "model_id": "eleven_multilingual_v2"},
        )

    def test_requires_server_side_elevenlabs_key(self):
        with patch.dict(os.environ, {}, clear=True):
            with self.assertRaisesRegex(AIConfigurationError, "not configured"):
                generate_speech("A question")

    def test_rejects_key_id_instead_of_elevenlabs_api_key(self):
        with patch.dict(
            os.environ,
            {"ELEVENLABS_API_KEY": "key-id-value", "ELEVENLABS_VOICE_ID": "voice_123"},
            clear=True,
        ):
            with patch("server.urlopen") as mock_urlopen:
                with self.assertRaisesRegex(AIConfigurationError, "not the key ID"):
                    generate_speech("A question")

        mock_urlopen.assert_not_called()

    def test_includes_elevenlabs_validation_detail_for_bad_requests(self):
        error = HTTPError(
            "https://api.elevenlabs.io/v1/text-to-speech/voice_123",
            400,
            "bad request",
            {},
            BytesIO(
                b'{"detail":{"status":"invalid_model_id","message":"The selected voice is not compatible with this model."}}'
            ),
        )
        with patch.dict(
            os.environ,
            {"ELEVENLABS_API_KEY": "sk_test-key", "ELEVENLABS_VOICE_ID": "voice_123"},
            clear=False,
        ):
            with patch("server.urlopen", side_effect=error):
                with self.assertRaisesRegex(
                    AIProviderError,
                    "The selected voice is not compatible with this model",
                ):
                    generate_speech("A question")


class StandardsCoverageTests(unittest.TestCase):
    def test_includes_every_k_to_8_standard_from_the_supplied_document(self):
        expected_counts = {
            "K": 23,
            "1": 21,
            "2": 26,
            "3": 25,
            "4": 28,
            "5": 26,
            "6": 30,
            "7": 25,
            "8": 27,
        }
        domain_ranges = {
            "K": {"CC": range(1, 8), "OA": range(1, 6), "NBT": range(1, 2), "MD": range(1, 5), "G": range(1, 7)},
            "1": {"OA": range(1, 9), "NBT": range(1, 7), "MD": range(1, 5), "G": range(1, 4)},
            "2": {"OA": range(1, 5), "NBT": range(1, 10), "MD": range(1, 11), "G": range(1, 4)},
            "3": {"OA": range(1, 10), "NBT": range(1, 4), "NF": range(1, 4), "MD": range(1, 9), "G": range(1, 3)},
            "4": {"OA": range(1, 6), "NBT": range(1, 7), "NF": range(1, 8), "MD": range(1, 8), "G": range(1, 4)},
            "5": {"OA": range(1, 4), "NBT": range(1, 8), "NF": range(1, 8), "MD": range(1, 6), "G": range(1, 5)},
            "6": {"RP": range(1, 4), "NS": range(1, 9), "EE": range(1, 10), "G": range(1, 5), "SP": range(0, 6)},
            "7": {"RP": range(1, 4), "NS": range(1, 4), "EE": range(1, 5), "G": range(1, 7), "SP": range(0, 9)},
            "8": {"NS": range(1, 3), "EE": range(1, 9), "F": range(1, 6), "G": range(1, 10), "SP": range(1, 4)},
        }
        grades = {grade["id"]: grade for grade in STANDARDS["grades"]}

        for grade_id, expected_count in expected_counts.items():
            with self.subTest(grade=grade_id):
                skills = grades[grade_id]["skills"]
                self.assertEqual(len(skills), expected_count)
                self.assertEqual(len({skill["code"] for skill in skills}), expected_count)
                expected_codes = {
                    f"KY.{grade_id}.{domain}.{number}"
                    for domain, numbers in domain_ranges[grade_id].items()
                    for number in numbers
                }
                self.assertEqual({skill["code"] for skill in skills}, expected_codes)
                self.assertTrue(all(skill.get("statement") for skill in skills))
                self.assertTrue(all(skill.get("sourcePage") for skill in skills))

    def test_k_to_8_statements_exclude_pdf_layout_artifacts(self):
        forbidden_text = ("Standards Clarifications", "Attending to the Standards", "Example:")

        for grade in STANDARDS["grades"][:9]:
            for skill in grade["skills"]:
                with self.subTest(code=skill["code"]):
                    for text in forbidden_text:
                        self.assertNotIn(text, skill["statement"])
                    self.assertNotRegex(skill["statement"], r"\b\d{2,3}\s+Standards\b")


class RequestValidationTests(unittest.TestCase):
    def test_accepts_selected_standards_for_the_requested_grade(self):
        request = valid_request()

        self.assertEqual(request["grade"]["label"], "Grade 8")
        self.assertEqual([skill["id"] for skill in request["skills"]], ["8.EE.7", "8.F.4"])

    def test_accepts_a_single_selected_standard(self):
        request = validate_request({"gradeId": "8", "standardIds": ["8.EE.7"]})

        self.assertEqual([skill["id"] for skill in request["skills"]], ["8.EE.7"])

    def test_rejects_standards_from_another_grade(self):
        with self.assertRaisesRegex(InvalidRequest, "chosen grade"):
            validate_request({"gradeId": "8", "standardIds": ["6.RP.3", "8.F.4"]})

    def test_rejects_empty_duplicate_or_too_many_standards(self):
        for selected in (
            [],
            ["8.EE.7", "8.EE.7"],
            ["8.EE.1", "8.EE.2", "8.EE.3", "8.EE.4", "8.EE.5", "8.EE.6", "8.EE.7", "8.EE.8", "8.F.1"],
        ):
            with self.subTest(selected=selected):
                with self.assertRaises(InvalidRequest):
                    validate_request({"gradeId": "8", "standardIds": selected})


class AssessmentResponseTests(unittest.TestCase):
    def provider_response(self, standard_ids=None):
        request = valid_request()
        standard_ids = standard_ids or [skill["id"] for skill in request["skills"]]
        questions = [
            {
                "standardId": standard_id,
                "prompt": f"Original question for {standard_id}?",
                "answer": "7",
                "steps": ["Use the given relationship.", "Calculate the answer."],
            }
            for standard_id in standard_ids
        ]
        return request, {
            "choices": [{"message": {"content": json.dumps({"questions": questions})}}]
        }

    def test_maps_provider_questions_to_trusted_standard_metadata(self):
        request, response = self.provider_response()

        items = extract_assessment(response, request)

        self.assertEqual([item["standardId"] for item in items], ["8.EE.7", "8.F.4"])
        self.assertEqual(items[0]["standardCode"], "KY.8.EE.7")
        self.assertEqual(items[0]["practice"], request["skills"][0]["practice"])

    def test_rejects_missing_or_unselected_standard(self):
        request, response = self.provider_response(["8.EE.7", "6.RP.3"])

        with self.assertRaises(AIProviderError):
            extract_assessment(response, request)

    def test_requests_one_question_per_selected_skill_from_provider(self):
        request_data = valid_request()
        provider_response = {
            "choices": [
                {
                    "message": {
                        "content": json.dumps(
                            {
                                "questions": [
                                    {
                                        "standardId": skill["id"],
                                        "prompt": "Find the value.",
                                        "answer": "7",
                                        "steps": ["Calculate."],
                                    }
                                    for skill in request_data["skills"]
                                ]
                            }
                        )
                    }
                }
            ]
        }

        class FakeResponse:
            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

            def read(self):
                return json.dumps(provider_response).encode("utf-8")

        with patch.dict(
            os.environ,
            {
                "OPENAI_API_KEY": "test-key",
                "OPENAI_BASE_URL": "https://example.test/v1",
                "OPENAI_MODEL": "test-model",
            },
            clear=False,
        ):
            with patch("server.urlopen", return_value=FakeResponse()) as mock_urlopen:
                items = generate_assessment(request_data)

        self.assertEqual(len(items), 2)
        sent = mock_urlopen.call_args.args[0]
        self.assertEqual(sent.full_url, "https://example.test/v1/chat/completions")
        self.assertEqual(sent.get_header("Authorization"), "Bearer test-key")
        body = json.loads(sent.data.decode("utf-8"))
        provider_context = json.loads(body["messages"][1]["content"])
        self.assertEqual(
            provider_context["skills"][0]["standard_statement"],
            request_data["skills"][0]["statement"],
        )

    def test_explains_ollama_model_not_found(self):
        error = HTTPError(
            "http://127.0.0.1:11434/v1/chat/completions",
            404,
            "not found",
            {},
            None,
        )
        with patch.dict(
            os.environ,
            {
                "OPENAI_BASE_URL": "http://127.0.0.1:11434/v1",
                "OPENAI_MODEL": "missing-model:latest",
                "OPENAI_API_KEY": "",
            },
            clear=False,
        ):
            with patch("server.urlopen", side_effect=error):
                with self.assertRaisesRegex(AIProviderError, "Ollama returned 404"):
                    generate_assessment(valid_request())


class LessonPlanTests(unittest.TestCase):
    def valid_plan(self):
        return {
            "title": "Count and compose groups",
            "objective": "Students will count a group of objects and explain the total.",
            "materials": ["Counters", "Ten-frame"],
            "warmup": {
                "teacherActions": "Show a small group of counters.",
                "studentActions": "Count each counter aloud.",
            },
            "model": {
                "teacherActions": "Model organizing counters on a ten-frame.",
                "studentActions": "Describe how the organized group helps them count.",
            },
            "guidedPractice": {
                "teacherActions": [
                    "Present a new group.",
                    "Ask students to show a strategy.",
                ],
                "studentActions": "Use counters or a drawing to find the total.",
            },
            "independentPractice": {
                "teacherActions": "Ask students to count a final group independently.",
                "studentActions": "Write the total and explain their count.",
            },
            "checkForUnderstanding": {
                "prompt": "How many objects are in this group?",
                "expectedEvidence": [
                    "The student counts each object once.",
                    "The student gives the total.",
                ],
                "ifNotYet": "Reorganize the objects and count together, touching each once.",
            },
            "support": "Use a smaller group and move one object at a time.",
            "extension": "Ask the student to represent the same total in two ways.",
        }

    def provider_response(self, plan=None):
        return {
            "choices": [
                {
                    "message": {
                        "content": json.dumps(plan or self.valid_plan()),
                    }
                }
            ]
        }

    def test_validates_one_eligible_skill_and_status(self):
        request = valid_lesson_request("needs work")

        self.assertEqual(request["skill"]["id"], "K.CC.5")
        self.assertEqual(request["status"], "needs work")
        self.assertEqual(request["duration_minutes"], 30)

    def test_rejects_mastered_or_wrong_grade_skills(self):
        with self.assertRaisesRegex(InvalidRequest, "Not started or Needs work"):
            valid_lesson_request("mastered")

        with self.assertRaisesRegex(InvalidRequest, "chosen grade"):
            validate_lesson_request(
                {
                    "gradeId": "K",
                    "standardId": "8.EE.7",
                    "status": "not started",
                    "durationMinutes": 30,
                }
            )

    def test_extracts_trusted_skill_metadata_and_assigns_duration_timings(self):
        request = valid_lesson_request()
        plan = extract_lesson_plan(self.provider_response(), request)

        self.assertEqual(plan["standardCode"], "KY.K.CC.5")
        self.assertEqual(plan["durationMinutes"], 30)
        self.assertEqual(
            [step["phase"] for step in plan["lessonSteps"]],
            ["Warm-up", "Model", "Guided practice", "Independent practice"],
        )
        self.assertEqual(plan["checkForUnderstanding"]["prompt"], "How many objects are in this group?")
        self.assertEqual(
            plan["lessonSteps"][2]["teacherActions"],
            "Present a new group. Ask students to show a strategy.",
        )
        self.assertEqual(
            plan["checkForUnderstanding"]["expectedEvidence"],
            "The student counts each object once. The student gives the total.",
        )

        for duration, expected_minutes in (
            (30, [5, 10, 10, 5]),
            (45, [5, 15, 15, 10]),
            (60, [10, 20, 20, 10]),
        ):
            with self.subTest(duration=duration):
                duration_request = dict(request, duration_minutes=duration)
                duration_plan = extract_lesson_plan(self.provider_response(), duration_request)
                minutes = [step["minutes"] for step in duration_plan["lessonSteps"]]
                self.assertEqual(minutes, expected_minutes)
                self.assertEqual(sum(minutes), duration)

        invalid_plan = self.valid_plan()
        invalid_plan.pop("guidedPractice")
        with self.assertRaisesRegex(AIProviderError, "incomplete lesson phase"):
            extract_lesson_plan(self.provider_response(invalid_plan), request)

    def test_sends_only_skill_context_to_the_configured_provider(self):
        request_data = valid_lesson_request("needs work")

        class FakeResponse:
            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

            def read(self):
                return json.dumps(self_response).encode("utf-8")

        self_response = self.provider_response()
        with patch.dict(
            os.environ,
            {
                "OPENAI_API_KEY": "test-key",
                "OPENAI_BASE_URL": "https://example.test/v1",
                "OPENAI_MODEL": "test-model",
            },
            clear=False,
        ):
            with patch("server.urlopen", return_value=FakeResponse()) as mock_urlopen:
                plan = generate_lesson_plan(request_data)

        self.assertEqual(plan["status"], "needs work")
        request_body = json.loads(mock_urlopen.call_args.args[0].data.decode("utf-8"))
        provider_context = json.loads(request_body["messages"][1]["content"])
        self.assertEqual(provider_context["student_status"], "needs work")
        self.assertEqual(provider_context["standard"]["code"], "KY.K.CC.5")
        self.assertEqual(provider_context["lesson_duration_minutes"], 30)
        self.assertNotIn("student_name", provider_context)


class LessonChatTests(unittest.TestCase):
    def test_validates_lesson_context_and_turn_order(self):
        payload = valid_lesson_chat_payload()
        payload["messages"].extend(
            [
                {"role": "assistant", "content": "Use a ten-frame or a drawing."},
                {"role": "user", "content": "What is a quick ten-frame example?"},
            ]
        )
        request = validate_lesson_chat_request(payload)

        self.assertEqual(request["skill"]["id"], "K.CC.5")
        self.assertEqual(request["lesson_context"]["title"], "Count and compose groups")
        self.assertEqual([message["role"] for message in request["messages"]], ["user", "assistant", "user"])
        self.assertNotIn("student_name", request)

    def test_rejects_invalid_history_timing_and_oversized_messages(self):
        invalid_history = valid_lesson_chat_payload()
        invalid_history["messages"] = [{"role": "assistant", "content": "Hello"}]
        with self.assertRaisesRegex(InvalidRequest, "alternate"):
            validate_lesson_chat_request(invalid_history)

        invalid_timing = valid_lesson_chat_payload()
        invalid_timing["durationMinutes"] = 45
        with self.assertRaisesRegex(InvalidRequest, "timings"):
            validate_lesson_chat_request(invalid_timing)

        oversized_message = valid_lesson_chat_payload()
        oversized_message["messages"][0]["content"] = "x" * 1_201
        with self.assertRaisesRegex(InvalidRequest, "1,200 characters"):
            validate_lesson_chat_request(oversized_message)

    def test_sends_only_lesson_and_chat_context_and_extracts_reply(self):
        payload = valid_lesson_chat_payload()
        request_data = validate_lesson_chat_request(payload)
        provider_response = {
            "choices": [
                {
                    "message": {
                        "content": json.dumps(
                            {"reply": "Try arranging counters in a ten-frame."}
                        )
                    }
                }
            ]
        }

        class FakeResponse:
            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

            def read(self):
                return json.dumps(provider_response).encode("utf-8")

        with patch.dict(
            os.environ,
            {
                "OPENAI_API_KEY": "test-key",
                "OPENAI_BASE_URL": "https://example.test/v1",
                "OPENAI_MODEL": "test-model",
            },
            clear=False,
        ):
            with patch("server.urlopen", return_value=FakeResponse()) as mock_urlopen:
                reply = generate_lesson_chat(request_data)

        self.assertEqual(reply, "Try arranging counters in a ten-frame.")
        request_body = json.loads(mock_urlopen.call_args.args[0].data.decode("utf-8"))
        provider_messages = request_body["messages"]
        self.assertEqual(provider_messages[1:], request_data["messages"])
        self.assertIn("KY.K.CC.5", provider_messages[0]["content"])
        self.assertIn("Count and compose groups", provider_messages[0]["content"])
        self.assertNotIn("Test Student", provider_messages[0]["content"])

        invalid_response = {"choices": [{"message": {"content": '{"reply": ""}'}}]}
        with self.assertRaisesRegex(AIProviderError, "incomplete or invalid"):
            extract_lesson_chat(invalid_response)


class LessonPlanEndpointTests(unittest.TestCase):
    def test_lesson_plan_endpoint_returns_generated_plan(self):
        lesson_plan = {"title": "Count and compose groups", "standardCode": "KY.K.CC.5"}
        server = ThreadingHTTPServer(("127.0.0.1", 0), BeamHandler)
        thread = threading.Thread(target=server.serve_forever)
        thread.start()
        try:
            with patch("server.generate_lesson_plan", return_value=lesson_plan) as generate:
                connection = HTTPConnection("127.0.0.1", server.server_port, timeout=5)
                body = json.dumps(
                    {
                        "gradeId": "K",
                        "standardId": "K.CC.5",
                        "status": "not started",
                        "durationMinutes": 30,
                    }
                )
                connection.request(
                    "POST",
                    "/api/lesson-plan",
                    body=body,
                    headers={"Content-Type": "application/json"},
                )
                response = connection.getresponse()
                payload = json.loads(response.read().decode("utf-8"))
                connection.close()
        finally:
            server.shutdown()
            thread.join()
            server.server_close()

        self.assertEqual(response.status, 200)
        self.assertEqual(payload, {"lessonPlan": lesson_plan})
        generate.assert_called_once()


class LessonChatEndpointTests(unittest.TestCase):
    def test_lesson_chat_endpoint_returns_ai_reply(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), BeamHandler)
        thread = threading.Thread(target=server.serve_forever)
        thread.start()
        try:
            with patch("server.generate_lesson_chat", return_value="Try using counters.") as generate:
                connection = HTTPConnection("127.0.0.1", server.server_port, timeout=5)
                connection.request(
                    "POST",
                    "/api/lesson-chat",
                    body=json.dumps(valid_lesson_chat_payload()),
                    headers={"Content-Type": "application/json"},
                )
                response = connection.getresponse()
                payload = json.loads(response.read().decode("utf-8"))
                connection.close()
        finally:
            server.shutdown()
            thread.join()
            server.server_close()

        self.assertEqual(response.status, 200)
        self.assertEqual(payload, {"reply": "Try using counters."})
        generate.assert_called_once()


class SpeechEndpointTests(unittest.TestCase):
    def test_speech_endpoint_returns_audio_bytes(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), BeamHandler)
        thread = threading.Thread(target=server.serve_forever)
        thread.start()
        try:
            with patch("server.generate_speech", return_value=b"fake-mp3-audio") as generate:
                connection = HTTPConnection("127.0.0.1", server.server_port, timeout=5)
                connection.request(
                    "POST",
                    "/api/speech",
                    body=json.dumps({"text": "What is 2 + 2?"}),
                    headers={"Content-Type": "application/json"},
                )
                response = connection.getresponse()
                audio = response.read()
                content_type = response.getheader("Content-Type")
                connection.close()
        finally:
            server.shutdown()
            thread.join()
            server.server_close()

        self.assertEqual(response.status, 200)
        self.assertEqual(content_type, "audio/mpeg")
        self.assertEqual(audio, b"fake-mp3-audio")
        generate.assert_called_once_with("What is 2 + 2?")


if __name__ == "__main__":
    unittest.main()
