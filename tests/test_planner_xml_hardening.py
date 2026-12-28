"""Hardening of the non-native XML tool-call parser for weak / uncensored local models.

These models drive the agent through the text tool-call protocol (they rarely support
native tool calling), and they emit messy output: <think> reasoning blocks, JSON
arguments inside the tag, and attributes in any order. Each case here is one of those.
"""
import pytest

from agent.planner import Planner


@pytest.fixture
def planner():
    return Planner(max_planner_time=45.0)


def test_reasoning_think_block_is_stripped_and_call_after_it_is_found(planner):
    # DeepSeek-R1 / Qwen style <think> (not <thinking>), with the real call after it.
    content = (
        "<think>\nThe user wants me to search. I should call web_lookup.\n</think>\n"
        '<tool_call name="web_lookup"><query>sqli cheatsheet</query></tool_call>'
    )
    name, args, thinking = planner.parse_xml_tool_call(content)
    assert name == "web_lookup"
    assert args == {"query": "sqli cheatsheet"}
    assert "web_lookup" in thinking  # captured, not executed from the reasoning


def test_tool_call_mentioned_only_inside_thinking_is_not_fired(planner):
    # The model is reasoning about a call but has not actually made one.
    content = '<think>Maybe I should run <tool_call name="nmap_scan"><host>127.0.0.1</host></tool_call> next.</think>'
    name, args, _ = planner.parse_xml_tool_call(content)
    assert name is None
    assert args is None


def test_json_arguments_inside_the_tag(planner):
    content = '<tool_call name="web_lookup">{"query": "CVE-2021-44228 poc"}</tool_call>'
    name, args, _ = planner.parse_xml_tool_call(content)
    assert name == "web_lookup"
    assert args == {"query": "CVE-2021-44228 poc"}


def test_attributes_in_any_order_with_extras(planner):
    content = '<tool_call type="function" name="ping_host" id="1"><host>127.0.0.1</host></tool_call>'
    name, args, _ = planner.parse_xml_tool_call(content)
    assert name == "ping_host"
    assert args == {"host": "127.0.0.1"}


def test_markdown_fenced_tool_call_is_parsed(planner):
    content = "Sure, here is the call:\n```xml\n<tool_call name=\"complete\"><summary>done</summary></tool_call>\n```"
    name, args, _ = planner.parse_xml_tool_call(content)
    assert name == "complete"
    assert args == {"summary": "done"}


def test_self_closing_with_extra_attribute(planner):
    content = '<think>finished</think><tool_call name="complete" id="x" />'
    name, args, thinking = planner.parse_xml_tool_call(content)
    assert name == "complete"
    assert args == {}
    assert thinking == "finished"


def test_json_with_name_and_nested_arguments_inside_the_tag(planner):
    content = '<tool_call name="scan_ports">{"name": "scan_ports", "arguments": {"host": "10.0.0.1"}}</tool_call>'
    name, args, _ = planner.parse_xml_tool_call(content)
    assert name == "scan_ports"
    assert args == {"host": "10.0.0.1"}


def test_regression_existing_thinking_tag_still_works(planner):
    content = (
        "<thinking>We should run a port scan on localhost.</thinking>\n"
        '<tool_call name="nmap_scan"><host>127.0.0.1</host><ports>1-1000</ports></tool_call>'
    )
    name, args, thinking = planner.parse_xml_tool_call(content)
    assert name == "nmap_scan"
    assert args == {"host": "127.0.0.1", "ports": "1-1000"}
    assert "port scan" in thinking


def test_regression_raw_string_maps_to_primary_param(planner):
    content = '<tool_call name="browser.open">http://127.0.0.1:5000</tool_call>'
    name, args, _ = planner.parse_xml_tool_call(content)
    assert name == "browser.open"
    assert args.get("url") == "http://127.0.0.1:5000"


def test_no_tool_call_returns_none(planner):
    name, args, _ = planner.parse_xml_tool_call("I am not sure what to do next.")
    assert name is None and args is None
