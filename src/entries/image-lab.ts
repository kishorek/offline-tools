import "../styles.css";
import { getTool } from "../catalog";
import { mountPage } from "../shell";
import { mountImageLab } from "../tools/image-lab";

mountPage(getTool("image-lab"), mountImageLab);
