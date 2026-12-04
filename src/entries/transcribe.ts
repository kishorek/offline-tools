import "../styles.css";
import { getTool } from "../catalog";
import { mountPage } from "../shell";
import { mountTranscribe } from "../tools/transcribe";

mountPage(getTool("transcribe"), mountTranscribe);
